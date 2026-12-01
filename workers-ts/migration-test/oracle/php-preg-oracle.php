<?php
declare(strict_types=1);

// Isolated synthetic input only; no application bootstrap or configuration.
// Binary inputs and outputs use hex, not lossy UTF-8 JSON conversion.
function oracle_bytes(mixed $hex): string {
    if (!is_string($hex) || strlen($hex) > 8192 || strlen($hex) % 2 !== 0
        || strspn($hex, '0123456789abcdefABCDEF') !== strlen($hex)) {
        throw new RuntimeException('Invalid bounded hex input');
    }
    $bytes = hex2bin($hex);
    if ($bytes === false) throw new RuntimeException('Invalid hex');
    return $bytes;
}

function observe(callable $operation): array {
    $warnings = [];
    set_error_handler(static function (int $severity) use (&$warnings): bool {
        $warnings[] = $severity === E_WARNING ? 'warning' : 'other';
        return true;
    });
    try {
        $value = $operation();
        $error = preg_last_error();
    } finally {
        restore_error_handler();
    }
    return ['value' => $value, 'warnings' => $warnings, 'pregLastError' => $error];
}

$input = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
if (!is_array($input) || array_keys($input) !== ['cases'] || !is_array($input['cases'])
    || !array_is_list($input['cases']) || count($input['cases']) > 128) {
    throw new RuntimeException('Invalid bounded oracle cases');
}
if (setlocale(LC_CTYPE, 'C') !== 'C') throw new RuntimeException('C locale unavailable');
$output = ['schema' => 'php-preg-oracle-output/v1', 'runtime' => [
    'phpVersion' => PHP_VERSION, 'phpVersionId' => PHP_VERSION_ID,
    'phpIntSize' => PHP_INT_SIZE, 'pcreVersion' => PCRE_VERSION,
    'pcreJit' => ini_get('pcre.jit'), 'backtrackLimit' => ini_get('pcre.backtrack_limit'),
    'recursionLimit' => ini_get('pcre.recursion_limit'), 'locale' => setlocale(LC_CTYPE, 0),
    'filterExtension' => extension_loaded('filter'),
], 'cases' => []];
$ids = [];
foreach ($input['cases'] as $row) {
    if (!is_array($row) || array_keys($row) !== ['id', 'patternsHex', 'subjectHex']
        || !is_string($row['id']) || !preg_match('/\A[a-z0-9-]{1,64}\z/D', $row['id'])
        || isset($ids[$row['id']]) || !is_array($row['patternsHex'])
        || !array_is_list($row['patternsHex']) || count($row['patternsHex']) > 8) {
        throw new RuntimeException('Invalid bounded oracle case');
    }
    $ids[$row['id']] = true;
    $patterns = array_map('oracle_bytes', $row['patternsHex']);
    $subject = oracle_bytes($row['subjectHex']);
    $matches = [];
    foreach ($patterns as $pattern) {
        $m = observe(static fn() => preg_match($pattern, $subject));
        $matches[] = ['result' => $m['value'], 'warnings' => $m['warnings'], 'pregLastError' => $m['pregLastError']];
    }
    // Re-run the exact ordered type-2 condition. false does not block;
    // subsequent patterns are visited until the first integer 1.
    $visited = [];
    $blocked = false;
    foreach ($patterns as $index => $pattern) {
        $m = observe(static fn() => preg_match($pattern, $subject));
        $visited[] = ['index' => $index, 'result' => $m['value'], 'warnings' => $m['warnings'], 'pregLastError' => $m['pregLastError']];
        if ($m['value'] === 1) { $blocked = true; break; }
    }
    $r = observe(static fn() => preg_replace($patterns, '', $subject));
    $output['cases'][] = ['id' => $row['id'], 'patternsHex' => $row['patternsHex'],
        'subjectHex' => $row['subjectHex'], 'matches' => $matches,
        'type2' => ['blocked' => $blocked, 'visited' => $visited],
        'type3' => ['kind' => $r['value'] === null ? 'null' : 'bytes',
            'resultHex' => $r['value'] === null ? null : bin2hex($r['value']),
            'warnings' => $r['warnings'], 'pregLastError' => $r['pregLastError']]];
}
echo json_encode($output, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES), "\n";
