# PCRE2 WebAssembly build

This directory contains a pinned PCRE2 10.49 WebAssembly engine and its C ABI. The build targets Linux x86_64 hosts using the WASI SDK 34 archive. It requires Python with `tarfile.data_filter`, GNU make, and the usual host tools needed by the PCRE2 configure script. It does not download or install dependencies.

Provide the original archives locally and choose a new build directory and a new output file:

```sh
python3 workers-ts/scripts/build-pcre2-wasm.py \
  --sdk-archive /path/to/wasi-sdk-34.0-x86_64-linux.tar.gz \
  --pcre-archive /path/to/pcre2-10.49.tar.gz \
  --build-dir /path/to/new-build-directory \
  --output /path/to/new-pcre2-10.49.wasm
```

The script verifies the archive and ABI SHA-256 values recorded in `build.json`, creates the build directory exclusively, safely extracts the archives, builds the static 8-bit library with one make job, and links the reactor module. The linker also writes `link.map` in the build directory to identify linked archive members. The output parent directory must already exist. The output is published only if its size and SHA-256 match `build.json`; an existing output is never overwritten. A failed build leaves its newly created build directory for inspection. No build or publication is performed by merely reading this directory.

The original configure command prints warnings that `--disable-pcre2grep` and `--disable-pcre2test` are unrecognized. They are retained for reproducibility, not claimed to disable those targets; only `libpcre2-8.la` is built. The separate grep callout options are retained from the verified configuration.

A matching artifact confirms the fixed output bytes; the archive and ABI hashes are checked before their use. Keep supplied files stable for the whole build. This recipe uses host configure tools and PATH and is not a hermetic build attestation; it does not establish compatibility with the deployed PHP version or complete PHP filtering semantics. Delimiters, modifiers, configuration decoding and URL behavior require their own validation. This engine is not connected to a production route by this build.

Official release URLs and source revisions are recorded in `build.json`. PCRE2's upstream notice is retained unchanged in `LICENCE.md`; fixed WASI libc, musl, dlmalloc and LLVM/compiler-rt notices and their source hashes are in `licenses/sources.json`. The SDK tarball itself does not carry those notices.

In the shared Cinagroup workspace, invoke the whole Python command through `bash /home/cina/cinagroup/tools/validate-serial.sh` once. Do not nest wrappers or run a concurrent compiler.
