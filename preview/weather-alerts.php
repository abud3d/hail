<?php

declare(strict_types=1);

const NCM_ALERTS_URL = 'https://www.ncm.gov.sa/ar/early-warning';

function hailWeatherAlerts(string $html, array $regionNames): array
{
    $document = new DOMDocument();
    if (!@$document->loadHTML('<meta charset="utf-8">' . $html, LIBXML_NONET)) {
        throw new RuntimeException('Invalid weather alert page');
    }
    $xpath = new DOMXPath($document);
    $links = $xpath->query('//div[contains(@class, "activeWeatherSection")]'
        . '//a[contains(@class, "arrowRight") and starts-with(@href, "/ar/early-warning/")]');
    if (!$links || !$links->length) {
        $count = $xpath->evaluate('string(//span[contains(@class,"warningIssues-text")'
            . ' and contains(., "إجمالي الإنذارات النشطة الصادرة")]/../span[contains(@class,"warningIssues-count")])');
        if (trim($count) === '0') {
            return [];
        }
        throw new RuntimeException('Weather alert listing unavailable');
    }
    $alerts = [];
    foreach ($links as $link) {
        $path = $link->getAttribute('href');
        $ariaLabel = $link->getAttribute('aria-label');
        $matchesRegion = false;
        foreach ($regionNames as $regionName) {
            if ($regionName !== '' && str_contains($ariaLabel, $regionName)) {
                $matchesRegion = true;
                break;
            }
        }
        if (!preg_match('~^/ar/early-warning/[0-9]+$~D', $path) || !$matchesRegion) {
            continue;
        }
        $card = $link->parentNode->parentNode;
        $labels = $xpath->query('.//div[contains(@class, "slider-alerts-text")]/p', $card);
        if (!$labels || $labels->length < 2) {
            throw new RuntimeException('Weather alert details unavailable');
        }
        $alerts[$path] = [
            'level' => trim($labels->item(0)->textContent),
            'event' => trim($labels->item(1)->textContent),
            'url' => 'https://www.ncm.gov.sa' . $path,
        ];
    }
    krsort($alerts, SORT_NATURAL);
    return array_slice(array_values($alerts), 0, 4);
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') !== __FILE__) {
    return;
}

$regions = [
    'hail' => ['منطقة حائل'],
    'riyadh' => ['منطقة الرياض'],
    'qassim' => ['منطقة القصيم'],
    'makkah' => ['منطقة مكة المكرمة', 'منطقة مكة'],
    'northern' => ['منطقة الحدود الشمالية', 'الحدود الشمالية'],
    'madinah' => ['منطقة المدينة المنورة', 'منطقة المدينة'],
    'asir' => ['منطقة عسير'],
    'bahah' => ['منطقة الباحة'],
    'tabuk' => ['منطقة تبوك'],
    'jawf' => ['منطقة الجوف'],
    'najran' => ['منطقة نجران'],
    'eastern' => ['المنطقة الشرقية', 'منطقة الشرقية'],
    'jazan' => ['منطقة جازان'],
];
$regionKey = $_GET['region'] ?? 'hail';
if (!is_string($regionKey) || !array_key_exists($regionKey, $regions)) {
    http_response_code(400);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    echo '{"error":"invalid_region"}';
    exit;
}

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
try {
    $context = stream_context_create(['http' => [
        'timeout' => 5, 'follow_location' => 0, 'user_agent' => 'TourismGuide/0.3.17',
    ]]);
    $html = @file_get_contents(NCM_ALERTS_URL, false, $context, 0, 2_000_000);
    if ($html === false) {
        throw new RuntimeException('Weather alert source unavailable');
    }
    $alerts = hailWeatherAlerts($html, $regions[$regionKey]);
    header('Cache-Control: public, max-age=300');
    echo json_encode(['alerts' => $alerts], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} catch (Throwable) {
    http_response_code(503);
    header('Cache-Control: no-store');
    echo '{"error":"alerts_unavailable"}';
}
