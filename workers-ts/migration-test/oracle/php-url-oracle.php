<?php
declare(strict_types=1);
if (setlocale(LC_CTYPE, 'C') !== 'C') throw new RuntimeException('C locale unavailable');
$cases = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
if (!is_array($cases) || count($cases) > 512) throw new RuntimeException('invalid cases');
$results=[];
foreach ($cases as $row) {
    $hex=$row['hex'];
    if (!is_string($hex) || strlen($hex)>8192 || strlen($hex)%2 || strspn($hex, '0123456789abcdef')!==strlen($hex)) throw new RuntimeException('invalid hex');
    $input=hex2bin($hex);
    $valid=filter_var($input, FILTER_VALIDATE_URL)!==false;
    $result=['id'=>$row['id'],'hex'=>$hex,'valid'=>$valid];
    if ($valid) {
        $parts=parse_url($input);
        if (!is_array($parts)) throw new RuntimeException('validated parse failed');
        foreach ($parts as $key=>$value) $result[$key]=$key==='port'?$value:bin2hex($value);
    }
    $results[]=$result;
}
echo json_encode(['schema'=>'php-url-oracle/v1','runtime'=>['phpVersion'=>PHP_VERSION,'phpVersionId'=>PHP_VERSION_ID,'phpIntSize'=>PHP_INT_SIZE,'pcreVersion'=>PCRE_VERSION,'pcreJit'=>ini_get('pcre.jit'),'backtrackLimit'=>ini_get('pcre.backtrack_limit'),'recursionLimit'=>ini_get('pcre.recursion_limit'),'locale'=>setlocale(LC_CTYPE,0),'filterExtension'=>extension_loaded('filter')],'results'=>$results], JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES),"\n";
