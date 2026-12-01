#!/usr/bin/env python3
"""Rebuild the reviewed PCRE2 WASI reactor from explicitly supplied archives.

No network access, install step, existing build directory, or output overwrite.
Run this only within the caller's existing serial build schedule.
"""
from __future__ import annotations

import argparse
import hashlib
import os
from pathlib import Path, PurePosixPath
import platform
import shlex
import subprocess
import sys
import tarfile
import tempfile

SDK_SHA = 'b761e3a0721dbae9c09a0059e5fdb2bf917d1b4a8a7b430fb3b5aafb0984b2c4'
PCRE_SHA = '929f0b20e62879252a15886b06c89f1edef61a363cbd5826fb041080a5e557ae'
ABI_SHA = '24e4ebbcd2116e3b17229c3a017815f53837eac84b3c213090305a22b5f922bb'
OUTPUT_SHA = 'f41c93ba93b68050f05e8c13cebc1b829b6e6a1cae6551e22ff3d8d6e6ef83a3'
OUTPUT_BYTES = 312789
SDK_ROOT = 'wasi-sdk-34.0-x86_64-linux'
PCRE_ROOT = 'pcre2-10.49'
CONFIGURE = [
    '--host=wasm32-wasi', '--enable-static', '--disable-shared', '--enable-unicode',
    '--disable-jit', '--disable-pcre2-16', '--disable-pcre2-32',
    # Retained byte-for-byte from the reviewed build: configure reports these
    # two flags as unrecognized. Only the library target is built below.
    '--disable-pcre2grep', '--disable-pcre2test',
    '--disable-pcre2grep-callout', '--disable-pcre2grep-callout-fork',
]
EXPORTS = [
    'malloc', 'free', 'pc_abi_version', 'pc_version', 'pc_caseless_restrict',
    'pc_error', 'pc_error_offset', 'pc_match_start', 'pc_match_end',
    'pc_active_handles', 'pc_release', 'pc_compile', 'pc_match', 'pc_utf', 'pc_crlf',
]


def digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def unpack(archive: Path, destination: Path, expected_root: str) -> None:
    if not hasattr(tarfile, 'data_filter'):
        raise RuntimeError('Python tarfile data filter required')
    with tarfile.open(archive, 'r:gz') as tar:
        members = tar.getmembers()
        seen: set[str] = set()
        for member in members:
            name = PurePosixPath(member.name)
            if (name.is_absolute() or not name.parts or name.parts[0] != expected_root
                    or any(part in ('..', '.') for part in name.parts)):
                raise ValueError('archive path outside expected root')
            key = str(name)
            if key in seen:
                raise ValueError('duplicate archive path')
            seen.add(key)
            if not (member.isdir() or member.isfile() or member.issym() or member.islnk()):
                raise ValueError('unsupported archive entry')
        # Python's data filter validates link targets and refuses paths escaping
        # destination, including paths through an earlier symlink.
        tar.extractall(destination, members=members, filter='data')
    if not (destination / expected_root).is_dir():
        raise ValueError('archive root missing')


def publish_exclusive(source: Path, output: Path) -> None:
    # The temporary file is created in the destination directory; hard-linking
    # it into the requested name is atomic and never replaces an existing file.
    fd, temp_name = tempfile.mkstemp(prefix='.pcre2-build-', dir=output.parent)
    temp = Path(temp_name)
    try:
        with os.fdopen(fd, 'wb') as dest, source.open('rb') as src:
            for block in iter(lambda: src.read(1024 * 1024), b''):
                dest.write(block)
            dest.flush()
            os.fsync(dest.fileno())
        os.link(temp, output)
    finally:
        temp.unlink(missing_ok=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sdk-archive', type=Path, required=True)
    parser.add_argument('--pcre-archive', type=Path, required=True)
    parser.add_argument('--build-dir', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if sys.platform != 'linux' or platform.machine() not in ('x86_64', 'amd64'):
        raise RuntimeError('this recipe requires Linux x86_64')
    sdk_archive = args.sdk_archive.resolve(strict=True)
    pcre_archive = args.pcre_archive.resolve(strict=True)
    build_dir = args.build_dir.absolute()
    output = args.output.absolute()
    abi = Path(__file__).resolve().parent.parent / 'vendor/pcre2/pcre2-abi.c'
    if digest(sdk_archive) != SDK_SHA or digest(pcre_archive) != PCRE_SHA or digest(abi) != ABI_SHA:
        raise ValueError('reviewed input SHA-256 mismatch')
    if output.exists() or output.is_symlink():
        raise FileExistsError('output must not already exist')
    if not output.parent.is_dir():
        raise FileNotFoundError('output parent must already exist')
    build_dir.mkdir(parents=False, exist_ok=False)
    unpack(sdk_archive, build_dir, SDK_ROOT)
    unpack(pcre_archive, build_dir, PCRE_ROOT)
    sdk = build_dir / SDK_ROOT
    pcre = build_dir / PCRE_ROOT
    clang = sdk / 'bin/clang'
    env = os.environ.copy()
    for name in ('CPPFLAGS', 'LDFLAGS', 'LIBS', 'CONFIG_SITE', 'MAKEFLAGS', 'MFLAGS'):
        env.pop(name, None)
    env.update({
        'CC': shlex.quote(str(clang)) + ' --target=wasm32-wasip1',
        'AR': str(sdk / 'bin/llvm-ar'), 'RANLIB': str(sdk / 'bin/llvm-ranlib'),
        'CFLAGS': '-Os -flto -fvisibility=hidden', 'LC_ALL': 'C', 'TZ': 'UTC',
    })
    subprocess.run(['./configure', *CONFIGURE], cwd=pcre, env=env, check=True)
    subprocess.run(['make', '-j1', 'libpcre2-8.la'], cwd=pcre, env=env, check=True)
    artifact = build_dir / 'pcre2-10.49.wasm'
    command = [str(clang), '--target=wasm32-wasip1', '-mexec-model=reactor', '-Os', '-flto',
               '-Wall', '-Wextra', '-Werror', '-I', str(pcre / 'src'), str(abi),
               str(pcre / '.libs/libpcre2-8.a')]
    command += [f'-Wl,--export={name}' for name in EXPORTS]
    command += ['-Wl,--export-memory', '-Wl,--initial-memory=2097152',
                '-Wl,--max-memory=67108864', '-Wl,-z,stack-size=262144',
                '-Wl,--strip-all', '-Xlinker', '-Map', '-Xlinker',
                str(build_dir / 'link.map'), '-o', str(artifact)]
    subprocess.run(command, cwd=pcre, env=env, check=True)
    if artifact.stat().st_size != OUTPUT_BYTES or digest(artifact) != OUTPUT_SHA:
        raise ValueError('built artifact differs from reviewed bytes; nothing published')
    publish_exclusive(artifact, output)
    print(f'published {output} ({OUTPUT_BYTES} bytes, sha256 {OUTPUT_SHA})')


if __name__ == '__main__':
    main()
