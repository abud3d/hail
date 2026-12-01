<?php

declare(strict_types=1);

const NCM_ALERTS_URL = 'https://www.ncm.gov.sa/ar/early-warning';

function hailWeatherAlerts(string $html): array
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
        if (!preg_match('~^/ar/early-warning/[0-9]+$~D', $path)
            || !str_contains($link->getAttribute('aria-label'), 'منطقة حائل')) {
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

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
try {
    $context = stream_context_create(['http' => [
        'timeout' => 5, 'follow_location' => 0, 'user_agent' => 'TourismGuide/0.3.4',
    ]]);
    $html = @file_get_contents(NCM_ALERTS_URL, false, $context, 0, 2_000_000);
    if ($html === false) {
        throw new RuntimeException('Weather alert source unavailable');
    }
    $alerts = hailWeatherAlerts($html);
    header('Cache-Control: public, max-age=300');
    echo json_encode(['alerts' => $alerts], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} catch (Throwable) {
    http_response_code(503);
    header('Cache-Control: no-store');
    echo '{"error":"alerts_unavailable"}';
}
