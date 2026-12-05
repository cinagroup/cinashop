# Native PHP byte expectations

`php-byte-oracle-output.json` is the exact stdout of the included synthetic
harness run using an isolated PHP 8.3.36 CLI. Its 274 Base64 cases and 264 direct
split cases preserve bytes as hexadecimal JSON. They cover incomplete sextets,
padding/invalid characters, every possible inserted byte, empty fields, and
CRLF/CR/LF ordering. The TypeScript test compares every decoded byte and rule.
These short cases are a bounded comparison, not an exhaustive proof.

`php-byte-oracle-provenance.json` records the actual source, binary, harness,
input and output hashes, invocation, runtime and case counts. The capture used
64-bit PHP, C locale and bundled PCRE 10.42, built without JIT. Consequently
`ini_get('pcre.jit')` returned `false` (the setting was unavailable), despite the
explicit `-d pcre.jit=0`. No PHP executable or upstream source is checked in.
The binary hash identifies this capture; a reproducible native binary is not
claimed. The source version is fixed, and is not asserted to be the latest
release or the production runtime.

To reproduce the native observations, obtain the official source archive:

- URL: <https://www.php.net/distributions/php-8.3.36.tar.xz>
- SHA-256: `dd54693aa334c5c4d72e9aee96b082c2473750a18a6c1d105789c93a3b1692fd`
- Size: 12,669,456 bytes; historical releases: <https://www.php.net/releases/>

Verify those archive bytes and extract into a new owned directory. From its
`php-8.3.36` root, the capture used:

```sh
bash /home/cina/cinagroup/tools/validate-serial.sh env CFLAGS='-O1 -g0' ./configure \
  --disable-all --enable-cli --disable-cgi --disable-phpdbg --enable-filter \
  --without-pear --without-libxml --disable-opcache --without-pcre-jit
bash /home/cina/cinagroup/tools/validate-serial.sh make -j1 sapi/cli/php
```

The serial wrapper is required on this workspace. Each command has exactly one
outer wrapper. Do not install this CLI or load the protected application. From
this oracle directory, set `PHP_CLI` to the absolute path of the newly built
`sapi/cli/php`, then capture to a new file:

```sh
bash /home/cina/cinagroup/tools/validate-serial.sh "$PHP_CLI" -n \
  -d pcre.jit=0 -d pcre.backtrack_limit=100000 -d pcre.recursion_limit=1000 \
  -d memory_limit=64M -d display_errors=0 -d log_errors=0 \
  php-byte-oracle.php < php-byte-oracle-input.json > php-byte-oracle-output.new.json
```

Check the exit status, empty stderr, all case IDs/inputs, exact output bytes and
recorded profile. CI uses the captured JSON; it does not build or run PHP. File
hash checks establish consistency of the checked-in capture, rather than an
independent signature of its origin.

This harness invokes only `base64_decode(..., false)` and the fixed native
`preg_split('/\r\n|\r|\n/', ...)` used by `filter_str`. It does not bootstrap
the application or establish `sys_config`, scalar coercion, URL/error behavior,
target runtime settings, authentication, database safety or deployment readiness.
It does not compare the separate PCRE2 10.49 Wasm pattern/replacement engine.

## Preg, URL and composed string-byte captures

The same isolated CLI and explicit invocation profile additionally captured:

- `php-preg-oracle`: 59 cases for matching, ordered type-2 decisions, and global
  literal-empty replacement. The candidate PCRE2 10.49 outputs match native
  PCRE 10.42 on these cases, including the consuming `\K` empty-retry cases.
- `php-url-oracle`: 114 cases for default FILTER_VALIDATE_URL followed by
  parse_url on successful validation. Hex fields preserve the parsed bytes;
  cases include hostless schemes, userinfo, ports, IPv6, and empty fields.
- `php-filter-string-oracle`: 93 cases for the application algorithm with
  already-resolved string-byte config and integer mode, including raw config
  truthiness, ordered errors/blocking and the URL branch's literal deletion and
  null concatenation. The synthetic function follows the source expression
  order, but omits var_dump and records its blocking branch as a tag.

Each family includes its own PHP harness, JSON input, exact stdout and
provenance JSON. Reproduce using the byte-capture command above with the
corresponding input and harness filenames, writing to a new output file.
Check all case IDs, bytes, runtime values, stderr and hashes. The native binary
is the one identified by the capture, not an independently reproducible build.

These captures use strict synthetic string/integer arguments and install a
warning handler that records severity classes while suppressing output. They
do not establish weak scalar conversion, sys_config decoding/defaults/cache,
application warning handlers, PHP exception presentation or the deployed
runtime. The candidate reports typed errors and diagnostics; it does not
emulate native warning messages or preg_last_error numbers. Explicit application
limits and unexpected host failures still throw. These are bounded comparisons,
not exhaustive engine equivalence or production release acceptance.
