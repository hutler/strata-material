"""Command-line entry points for people, agents and material graph tools."""

import argparse
import json
import os
import shutil
import sys
import tempfile
import uuid
from contextlib import contextmanager
from pathlib import Path

from .api import MAPS, describe, generate
from .quality import compare_normals, light_preview


def read_json(path):
    with path.open(encoding="utf-8-sig") as source:
        value = json.load(source)
    if not isinstance(value, dict):
        raise TypeError(f"{path} must contain a JSON object.")
    return value


@contextmanager
def atomic_output(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
    try:
        yield temporary
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def write_json(path, value):
    with atomic_output(path) as temporary:
        temporary.write_text(
            json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )


def protect_inputs(output, inputs):
    if any(p is not None and output.resolve() == p.resolve() for p in inputs):
        raise ValueError(f"Output would replace an input: {output}")


def bake(args):
    settings = read_json(args.settings) if args.settings else {}
    if args.normal_y:
        normal = settings.setdefault("normal", {})
        if not isinstance(normal, dict):
            raise ValueError("normal settings must be an object.")
        normal["dx"] = args.normal_y == "dx"
    overrides = {}
    for spec in args.override:
        key, eq, path = spec.partition("=")
        if not eq or not path or key not in MAPS or key in overrides:
            raise ValueError("Use --override MAP=PATH once per map.")
        overrides[key] = Path(path)
    single = args.out.suffix.lower() == ".png"
    maps = args.maps or (["normal"] if single else MAPS)
    if single and len(maps) != 1:
        raise ValueError("A PNG destination takes exactly one map.")
    dest = args.out.resolve()
    protect_inputs(
        dest if single else dest / "manifest.json",
        [args.input, args.settings, args.mask, *overrides.values()],
    )
    result = generate(
        args.input,
        preset=args.preset,
        settings=settings,
        maps=maps,
        mask=args.mask,
        overrides=overrides,
        seamless=args.seamless,
        max_size=args.max_size,
    )
    summary = {
        "version": 1,
        "size": list(result.size),
        "normal_y": result.normal_y,
        "preset": args.preset,
        "seamless": args.seamless,
        "settings": result.settings,
    }
    if single:
        with atomic_output(dest) as temporary:
            result.maps[maps[0]].save(temporary, format="PNG")
        return {**summary, "maps": {maps[0]: str(dest)}}
    # Each manifest refers to a complete immutable generation. A reader holding an
    # older manifest can finish reading its maps while another process publishes.
    folder = Path("runs") / uuid.uuid4().hex
    generation = dest / folder
    generation.mkdir(parents=True)
    try:
        for name, img in result.maps.items():
            img.save(generation / (name + ".png"), format="PNG")
        summary["maps"] = {name: (folder / (name + ".png")).as_posix() for name in maps}
        write_json(dest / "manifest.json", summary)
    except Exception:
        shutil.rmtree(generation)
        raise
    return {**summary, "manifest": str(dest / "manifest.json")}


def compare(args):
    inputs = [args.input, args.reference, args.baseline, args.regions, args.protected]
    if args.preview:
        protect_inputs(args.preview, [*inputs, args.report])
        if args.preview.suffix.lower() != ".webp":
            raise ValueError("Use a .webp filename for the animated preview.")
    if args.report:
        protect_inputs(args.report, inputs)
    if args.crop and not args.preview:
        raise ValueError("--crop requires --preview.")
    orientations = {
        "normal_y": args.normal_y,
        "reference_y": args.reference_y,
        "baseline_y": args.baseline_y,
    }
    report = compare_normals(
        args.input,
        args.reference,
        baseline=args.baseline,
        regions=read_json(args.regions) if args.regions else None,
        protected=args.protected,
        angles=args.angles,
        **orientations,
    )
    if args.preview:
        with atomic_output(args.preview) as temporary:
            light_preview(
                args.input,
                args.reference,
                temporary,
                baseline=args.baseline,
                crop=args.crop,
                **orientations,
            )
        report["preview"] = str(args.preview.resolve())
    if args.report:
        write_json(args.report, report)
    return report


def parser():
    root = argparse.ArgumentParser(
        prog="strata",
        description="Bake PBR maps and inspect them under a rotating light.",
    )
    commands = root.add_subparsers(dest="command", required=True)
    describe_cmd = commands.add_parser(
        "describe", help="Print control ranges, map IDs and resolved settings."
    )
    bake_cmd = commands.add_parser(
        "bake", help="Bake PNG maps from a surface photograph."
    )
    for cmd in (describe_cmd, bake_cmd):
        cmd.add_argument(
            "--preset", choices=("generic", "surface", "brick"), default="generic"
        )
    bake_cmd.add_argument("input", type=Path)
    bake_cmd.add_argument(
        "--out",
        required=True,
        type=Path,
        help="PNG (one map) or a material directory with manifest.json.",
    )
    bake_cmd.add_argument("--maps", nargs="+", choices=(*MAPS, "rough"))
    bake_cmd.add_argument(
        "--settings", type=Path, help="JSON object with partial preset overrides."
    )
    bake_cmd.add_argument(
        "--mask",
        type=Path,
        help="Registered grayscale image, white selects secondary material.",
    )
    bake_cmd.add_argument("--override", action="append", default=[], metavar="MAP=PATH")
    bake_cmd.add_argument("--normal-y", choices=("gl", "dx"))
    bake_cmd.add_argument("--seamless", action="store_true")
    bake_cmd.add_argument(
        "--max-size", type=int, default=2048, help="Long-edge limit in pixels (1–2048)."
    )
    query = commands.add_parser(
        "compare", help="Compare registered normals under a matched rotating light."
    )
    query.add_argument("input", type=Path)
    query.add_argument("--reference", required=True, type=Path)
    for name in ("baseline", "protected", "regions", "report", "preview"):
        query.add_argument("--" + name, type=Path)
    for name in ("normal-y", "reference-y", "baseline-y"):
        query.add_argument(
            "--" + name,
            choices=("gl", "dx"),
            default=None if name == "baseline-y" else "gl",
        )
    query.add_argument("--angles", type=int, default=24)
    query.add_argument(
        "--crop",
        type=int,
        nargs=4,
        metavar=("X", "Y", "W", "H"),
        help="Preview crop in source pixels.",
    )
    commands.add_parser("skill", help="Print the portable AI instructions as Markdown.")
    return root


def main():
    args = parser().parse_args()
    try:
        if args.command == "skill":
            package = Path(__file__).resolve().parent
            doc = package / "skill" / "SKILL.md"
            if not doc.is_file():
                doc = package.parent / "skills" / "strata-material" / "SKILL.md"
            sys.stdout.buffer.write(doc.read_bytes())
            return 0
        if args.command == "bake":
            result = bake(args)
        elif args.command == "compare":
            result = compare(args)
        else:
            result = describe(args.preset)
        # ASCII escapes make stdout safe for older Windows terminal encodings.
        print(json.dumps(result, allow_nan=False))
        return 0
    except (TypeError, ValueError, OSError, RuntimeError) as error:
        print(json.dumps({"error": str(error)}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
