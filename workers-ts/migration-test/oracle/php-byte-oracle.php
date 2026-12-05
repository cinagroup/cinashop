<?php
declare(strict_types=1);

// Run with a pinned isolated CLI and -n. No application bootstrap or sys_config.
// Hex JSON carries binary strings without UTF-8/JSON conversion loss.
function input_bytes(array $row): string {
    $hex = $row['inputHex'] ?? null;
    if (!is_string($hex) || strlen($hex) > 8192 || strlen($hex) % 2 !== 0
        || strspn($hex, '0123456789abcdefABCDEF') !== strlen($hex)) {
        throw new RuntimeException('Invalid oracle hex input');
    }
    $bytes = hex2bin($hex);
    if ($bytes === false) throw new RuntimeException('Invalid oracle bytes');
    return $bytes;
}

function rule_hex(string $decoded): array {
    $rules = preg_split('/\r\n|\r|\n/', $decoded);
    if ($rules === false) throw new RuntimeException('Oracle preg_split failed');
    return array_map('bin2hex', $rules);
}

$input = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
if (!is_array($input) || !isset($input['base64'], $input['split'])
    || !is_array($input['base64']) || !is_array($input['split'])
    || count($input['base64']) + count($input['split']) > 1024) {
    throw new RuntimeException('Invalid bounded oracle cases');
}
if (setlocale(LC_CTYPE, 'C') !== 'C') throw new RuntimeException('C locale unavailable');
$output = [
    'schema' => 'php-byte-oracle-output/v1',
    'runtime' => [
        'phpVersion' => PHP_VERSION,
        'phpVersionId' => PHP_VERSION_ID,
        'phpIntSize' => PHP_INT_SIZE,
        'pcreVersion' => PCRE_VERSION,
        'pcreJit' => ini_get('pcre.jit'),
        'backtrackLimit' => ini_get('pcre.backtrack_limit'),
        'recursionLimit' => ini_get('pcre.recursion_limit'),
        'locale' => setlocale(LC_CTYPE, 0),
        'filterExtension' => extension_loaded('filter'),
    ],
    'base64' => [],
    'split' => [],
];
foreach ($input['base64'] as $row) {
    $decoded = base64_decode(input_bytes($row), false);
    $output['base64'][] = ['id' => $row['id'], 'inputHex' => $row['inputHex'],
        'decodedHex' => bin2hex($decoded), 'rulesHex' => rule_hex($decoded)];
}
foreach ($input['split'] as $row) {
    $output['split'][] = ['id' => $row['id'], 'inputHex' => $row['inputHex'],
        'rulesHex' => rule_hex(input_bytes($row))];
}
echo json_encode($output, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES), "\n";
