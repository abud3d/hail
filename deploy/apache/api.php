<?php
declare(strict_types=1);

if (($_SERVER['HAIL_PRIVATE_READY'] ?? $_SERVER['REDIRECT_HAIL_PRIVATE_READY'] ?? '') !== '1') {
    http_response_code(503);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo '{"error":"فعّل حماية مجلد HAIL الخاص في خادم الويب قبل تشغيل قاعدة البيانات."}';
    exit;
}
$private = __DIR__ . '/_hail_private';
$directory = $private . '/state';
if (!is_dir($directory)) {
    @mkdir($directory, 0700);
}
putenv('HAIL_STATE_DIR=' . $directory);
require $private . '/api.php';
