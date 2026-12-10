#!/usr/bin/env python3
"""Carry an outgoing Next build's static assets into a prepared local deployment."""

import argparse
import fcntl
import json
import os
import shutil
import stat
import sys
import tempfile
from contextlib import ExitStack
from pathlib import Path


def static_dir(release):
    root = Path(release).expanduser().absolute()
    build = root / ".next"
    marker = build / "BUILD_ID"
    assets = build / "static"
    if any(p.is_symlink() for p in (root, build, marker, assets)):
        raise ValueError(f"expected real release directories and BUILD_ID under {root}")
    if not marker.is_file() or not marker.read_text().strip() or not assets.is_dir():
        raise ValueError(f"not a built Next release: {root}")
    return assets.resolve()


def inventory(root):
    """Index files and directories, detecting path-type conflicts before copying."""
    entries = {}

    def visit(directory):
        for path in directory.iterdir():
            mode = path.lstat().st_mode
            if not (stat.S_ISREG(mode) or stat.S_ISDIR(mode)):
                raise ValueError(f"unexpected link or special file: {path}")
            directory_entry = stat.S_ISDIR(mode)
            entries[path.relative_to(root)] = directory_entry
            if directory_entry:
                visit(path)

    visit(root)
    return entries


def same_bytes(first, second):
    if first.stat().st_size != second.stat().st_size:
        return False
    with first.open("rb") as a, second.open("rb") as b:
        while True:
            block = a.read(1024 * 1024)
            if block != b.read(1024 * 1024):
                return False
            if not block:
                return True


def audit(source, target):
    old = inventory(source)
    new = inventory(target)
    files = {name for name, is_directory in old.items() if not is_directory}
    shared = old.keys() & new.keys()
    structural = sorted(str(name) for name in shared if old[name] != new[name])
    shared_files = [name for name in files & new.keys() if not new[name]]
    conflicts = sorted(str(name) for name in shared_files if not same_bytes(source / name, target / name))
    return {
        "sourceFiles": len(files),
        "same": len(shared_files) - len(conflicts),
        "missing": sorted(str(name) for name in files - new.keys()),
        "conflicts": conflicts,
        "structureConflicts": structural,
        "safeToApply": not (conflicts or structural),
    }


def add_asset(source, destination, staging):
    destination.parent.mkdir(parents=True, exist_ok=True)
    # Keep partial writes outside the served tree. link() publishes complete
    # bytes in one step and cannot replace a file from a concurrent publisher.
    with tempfile.NamedTemporaryFile(dir=staging) as draft, source.open("rb") as original:
        shutil.copyfileobj(original, draft)
        draft.flush()
        os.fchmod(draft.fileno(), stat.S_IMODE(os.fstat(original.fileno()).st_mode) & 0o777)
        os.fsync(draft.fileno())
        try:
            os.link(draft.name, destination)
        except FileExistsError:
            if destination.is_symlink() or not destination.is_file() or not same_bytes(source, destination):
                raise ValueError(f"conflicting destination: {destination}")
            return False
    return True


def run(args):
    source, target = static_dir(args.outgoing), static_dir(args.incoming)
    if source == target or source in target.parents or target in source.parents:
        raise ValueError("provide two distinct, non-overlapping built releases")
    with ExitStack() as cleanup:
        if args.apply:
            fd = os.open(target, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            cleanup.callback(os.close, fd)
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        result = audit(source, target)
        if args.apply and result["safeToApply"]:
            copied = 0
            for name in result["missing"]:
                if add_asset(source / name, target / name, target.parent):
                    copied += 1
            result = audit(source, target)
            if not result["safeToApply"] or result["missing"]:
                raise ValueError("static assets changed during handoff; verify the prepared build again")
            result["copied"] = copied
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("outgoing", help="built release whose open tabs must keep working")
    parser.add_argument("incoming", help="built release about to serve those tabs")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true", help="list missing paths and conflicts")
    mode.add_argument("--apply", action="store_true", help="add missing static assets and verify their contents")
    try:
        result = run(parser.parse_args())
    except (OSError, ValueError) as error:
        result = {"safeToApply": False, "error": str(error)}
    print(json.dumps(result, indent=2))
    return 0 if result["safeToApply"] else 2


if __name__ == "__main__":
    sys.exit(main())
