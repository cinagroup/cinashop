<?php
declare(strict_types=1);

// Synthetic byte-stage observation only. Does not load the application or sys_config.
// The handler records and suppresses warnings; real framework warning behavior is not proved.
final class SyntheticFilterBlocked extends RuntimeException {}

function fixture_bytes(mixed $hex): string {
    if (!is_string($hex) || strlen($hex) > 8192 || strlen($hex) % 2 !== 0
        || strspn($hex, '0123456789abcdefABCDEF') !== strlen($hex)) {
        throw new RuntimeException('Invalid bounded fixture hex');
    }
    $value = hex2bin($hex);
    if ($value === false) throw new RuntimeException('Invalid fixture hex');
    return $value;
}

/** Subject, configured encoded data and type are supplied synthetic values. */
function synthetic_filter_string(string $str, string $param_filter_data, int $param_filter_type): ?string {
    $rules = preg_split('/\r\n|\r|\n/', base64_decode($param_filter_data, false));
    if ($param_filter_data) {
        switch ($param_filter_type) {
            case 2:
                foreach ($rules as $rule) {
                    if (preg_match($rule, $str)) {
                        // The real application var_dump/exception is deliberately not reproduced:
                        // never echo input; record only that the branch blocked.
                        throw new SyntheticFilterBlocked();
                    }
                }
                break;
            case 3:
                if (filter_var($str, FILTER_VALIDATE_URL)) {
                    $url = parse_url($str);
                    if (!isset($url['scheme'])) return $str;
                    $host = $url['scheme'] . '://' . $url['host'];
                    $str = $host . preg_replace($rules, '', str_replace($host, '', $str));
                } else {
                    $str = preg_replace($rules, '', $str);
                }
                break;
        }
    }
    return $str;
}

$input = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
if (!is_array($input) || array_keys($input) !== ['cases'] || !is_array($input['cases'])
    || !array_is_list($input['cases']) || count($input['cases']) > 100) {
    throw new RuntimeException('Invalid fixture envelope');
}
if (setlocale(LC_CTYPE, 'C') !== 'C') throw new RuntimeException('C locale unavailable');
$output = ['schema' => 'php-filter-string-oracle-output/v1', 'runtime' => [
    'phpVersion' => PHP_VERSION, 'phpVersionId' => PHP_VERSION_ID,
    'phpIntSize' => PHP_INT_SIZE, 'pcreVersion' => PCRE_VERSION,
    'pcreJit' => ini_get('pcre.jit'), 'backtrackLimit' => ini_get('pcre.backtrack_limit'),
    'recursionLimit' => ini_get('pcre.recursion_limit'), 'locale' => setlocale(LC_CTYPE, 0),
    'filterExtension' => extension_loaded('filter'),
], 'cases' => []];
$ids = [];
foreach ($input['cases'] as $case) {
    if (!is_array($case) || array_keys($case) !== ['id', 'dataHex', 'type', 'subjectHex']
        || !is_string($case['id']) || $case['id'] === '' || strlen($case['id']) > 64
        || strspn($case['id'], 'abcdefghijklmnopqrstuvwxyz0123456789-') !== strlen($case['id'])
        || isset($ids[$case['id']]) || !is_int($case['type'])) throw new RuntimeException('Invalid fixture case');
    $ids[$case['id']] = true;
    $data = fixture_bytes($case['dataHex']);
    $subject = fixture_bytes($case['subjectHex']);
    $warnings = [];
    set_error_handler(static function (int $severity) use (&$warnings): bool {
        $warnings[] = match ($severity) {
            E_WARNING, E_USER_WARNING => 'warning',
            E_NOTICE, E_USER_NOTICE => 'notice',
            E_DEPRECATED, E_USER_DEPRECATED => 'deprecated',
            default => 'other',
        };
        return true;
    });
    $kind = 'throwable'; $resultHex = null; $throwableClass = null;
    try {
        $value = synthetic_filter_string($subject, $data, $case['type']);
        $kind = $value === null ? 'null' : 'bytes';
        if ($value !== null) $resultHex = bin2hex($value);
    } catch (SyntheticFilterBlocked $blocked) {
        $kind = 'blocked';
    } catch (Throwable $error) {
        // Do not serialize arbitrary exception messages or input bytes into errors.
        $throwableClass = get_class($error);
    } finally {
        $pregLastError = preg_last_error();
        restore_error_handler();
    }
    $output['cases'][] = ['id' => $case['id'], 'valueKind' => $kind, 'resultHex' => $resultHex,
        'throwableClass' => $throwableClass, 'warnings' => $warnings, 'pregLastError' => $pregLastError];
}
echo json_encode($output, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES), "\n";
