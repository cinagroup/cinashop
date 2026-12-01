# PHP compatibility source attribution

The TypeScript byte, preg delimiter/replacement and URL compatibility code in
`src/services/work/` was developed against the fixed PHP 8.3.36 source archive.
`PhpUrl.ts` adapts the default FILTER_VALIDATE_URL/parse_url algorithm; it does
not expose every independent parse_url flag or use a WHATWG URL parser.

This product includes PHP software, freely available from
<http://www.php.net/software/>.

Retain the included PHP License 3.01 and upstream copyright/author notices
when redistributing the adapted source or derived build. `sources.json` pins
the archive and explicitly selected reference files. The PHP name does not
indicate endorsement of this product by the PHP Group.

The native interpreter used for bounded synthetic comparisons is not shipped
here. Its capture provenance is recorded in `migration-test/oracle/`; those
observations do not establish the target deployment's version, locale,
configuration decoding, error handler or full compatibility.
