<?php
declare(strict_types=1);

if (parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) === '/api.php') {
    require __DIR__ . '/api.php';
}
return false;
