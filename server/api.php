<?php
declare(strict_types=1);

require __DIR__ . '/community.php';

final class HttpError extends RuntimeException {}

function reply(array $data, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    exit;
}

function fail(int $status, string $message): never {
    throw new HttpError($message, $status);
}

function query(PDO $db, string $sql, array $values = []): PDOStatement {
    $statement = $db->prepare($sql);
    $statement->execute($values);
    return $statement;
}

function token(): string {
    return bin2hex(random_bytes(32));
}

function isToken(mixed $value): bool {
    return is_string($value) && preg_match('/\A[a-f0-9]{64}\z/D', $value) === 1;
}

function cleanText(mixed $value, int $max): string {
    if (!is_string($value) || !preg_match('//u', $value)) fail(422, 'النص غير صالح.');
    $value = trim($value);
    if ($value === '' || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f]/', $value) ||
        preg_match_all('/./us', $value) > $max) fail(422, 'تحقق من طول النص.');
    return $value;
}

function coordinates(mixed $point): array {
    if (!is_array($point) || !array_is_list($point) || count($point) !== 2) fail(422, 'الإحداثيات غير صالحة.');
    foreach ($point as $i => $number) {
        if ((!is_int($number) && !is_float($number)) || !is_finite($number) || abs($number) > ($i ? 90 : 180)) {
            fail(422, 'الإحداثيات غير صالحة.');
        }
    }
    return array_map(static fn ($number) => round($number, 6), $point);
}

function stopPoint(mixed $point): array {
    if (!is_array($point)) fail(422, 'المحطة غير صالحة.');
    return ['name' => cleanText($point['name'] ?? null, 80), 'point' => coordinates($point['point'] ?? null)];
}

function encode(array $value): string {
    return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
}

function member(PDO $db): array {
    $authorization = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    $credential = substr($authorization, 7);
    if (!str_starts_with($authorization, 'Bearer ') || !isToken($credential)) fail(401, 'انضم للرحلة أولًا.');
    $row = query($db, 'SELECT m.*, t.expires FROM trip_members m JOIN trips t ON t.id=m.trip WHERE credential=?',
        [hash('sha256', $credential)])->fetch();
    if (!$row || (int)$row['expires'] <= time()) fail(401, 'انتهت صلاحية العضوية أو الرحلة.');
    return $row;
}

function snapshot(PDO $db, string $id): array {
    $trip = query($db, 'SELECT title, stops, active, meeting, expires FROM trips WHERE id=?', [$id])->fetch();
    if (!$trip || (int)$trip['expires'] <= time()) fail(404, 'انتهت الرحلة أو أن رابطها غير صالح.');
    $trip['stops'] = json_decode($trip['stops'], true, flags: JSON_THROW_ON_ERROR);
    $trip['meeting'] = $trip['meeting'] === null ? null : json_decode($trip['meeting'], true, flags: JSON_THROW_ON_ERROR);
    $trip['active'] = (int)$trip['active'];
    $trip['expires'] = (int)$trip['expires'];
    $trip['members'] = [];
    foreach (query($db, 'SELECT id,name,role,location,located_at FROM trip_members WHERE trip=? ORDER BY rowid', [$id]) as $row) {
        $row['location'] = $row['location'] === null ? null : json_decode($row['location'], true, flags: JSON_THROW_ON_ERROR);
        $row['located_at'] = $row['located_at'] === null ? null : (int)$row['located_at'];
        $trip['members'][] = $row;
    }
    return $trip;
}

function notify(string $directory, string $trip): void {
    foreach (glob($directory . '/' . substr($trip, 0, 32) . '-*.sock') ?: [] as $path) {
        $socket = @stream_socket_client('unix://./' . basename($path), $code, $message, .05);
        if ($socket) fclose($socket);
    }
}

function reserveStream(string $directory) {
    $configured = getenv('HAIL_MAX_STREAMS');
    $limit = $configured && ctype_digit($configured) ? max(1, min(64, (int)$configured)) : 2;
    for ($slot = 0; $slot < $limit; $slot++) {
        $lock = @fopen($directory . '/stream-slot-' . $slot . '.lock', 'c');
        if (!$lock) continue;
        if (flock($lock, LOCK_EX | LOCK_NB)) return $lock;
        fclose($lock);
    }
    fail(503, 'وصل البث اللحظي إلى حد الاتصالات المتاحة. أعد الاتصال بعد قليل.');
}

function streamTrip(PDO $db, string $directory, array $member): never {
    $slot = reserveStream($directory);
    $trip = $member['trip'];
    $path = $directory . '/' . substr($trip, 0, 32) . '-' . bin2hex(random_bytes(5)) . '.sock';
    $socket = @stream_socket_server('unix://./' . basename($path));
    if (!$socket) fail(503, 'تعذر فتح الاتصال اللحظي.');
    chmod($path, 0600);
    register_shutdown_function(static function () use ($socket, $path, $slot): void {
        fclose($socket);
        fclose($slot);
        if (is_file($path) || file_exists($path)) unlink($path);
    });
    header('Content-Type: text/event-stream');
    header('X-Accel-Buffering: no');
    header('Cache-Control: private, no-store, no-transform');
    header('X-LiteSpeed-Cache-Control: no-cache');
    ini_set('zlib.output_compression', '0');
    while (ob_get_level() > 0) ob_end_clean();
    // Send a single startup comment to pass through small proxy buffers.
    echo ':' . str_repeat(' ', 8192) . "\n\n";
    set_time_limit(0);
    $until = min((int)$member['expires'], time() + 90);
    do {
        try {
            echo 'data: ' . encode(snapshot($db, $trip)) . "\n\n";
        } catch (HttpError) {
            break;
        }
        flush();
        if (connection_aborted() || time() >= $until) break;
        $remaining = max(1, $until - time());
        $connection = @stream_socket_accept($socket, $remaining);
        if (!$connection) break;
        fclose($connection);
        while ($connection = @stream_socket_accept($socket, 0)) fclose($connection);
    } while (true);
    exit;
}

function placeId(mixed $id): string {
    if (!is_string($id) || !preg_match('/\A[a-z0-9]{1,14}-[a-z0-9]{1,14}(?:-[0-9]{1,8})?\z/D', $id)) {
        fail(422, 'معرّف المكان غير صالح.');
    }
    return $id;
}

function reviewUser(PDO $db, bool $create): ?string {
    $cookie = $_COOKIE['hail_review'] ?? null;
    if (isToken($cookie)) {
        $hash = hash('sha256', $cookie);
        if (query($db, 'SELECT 1 FROM review_users WHERE id=?', [$hash])->fetchColumn()) return $hash;
    }
    if (!$create) return null;
    $cookie = token();
    $hash = hash('sha256', $cookie);
    query($db, 'INSERT INTO review_users (id) VALUES (?)', [$hash]);
    setcookie('hail_review', $cookie, ['expires' => time() + 31536000, 'httponly' => true,
        'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off', 'samesite' => 'Strict']);
    return $hash;
}

function reviews(PDO $db, string $place, ?string $author): array {
    $totals = query($db, 'SELECT COUNT(*) total, AVG(rating) average FROM place_ratings WHERE place=?', [$place])->fetch();
    $comments = query($db, "SELECT comment,author,display_name FROM place_comments WHERE place=? AND status='approved' ORDER BY id DESC LIMIT 50",
        [$place])->fetchAll();
    $pending = $author ? query($db,"SELECT comment,author,display_name FROM place_comments WHERE place=? AND author=? AND status='pending' ORDER BY id DESC LIMIT 20",
        [$place,$author])->fetchAll() : [];
    return ['rating' => $author ? (int)query($db, 'SELECT rating FROM place_ratings WHERE place=? AND author=?',
        [$place, $author])->fetchColumn() : 0, 'total' => (int)$totals['total'],
        'average' => $totals['average'] === null ? null : round((float)$totals['average'], 1),
        'comments' => array_column($comments,'comment'),
        'commentAuthors' => array_map(static fn ($row) => contributorName($row),$comments),
        'pending' => array_column($pending,'comment'),
        'pendingAuthors' => array_map(static fn ($row) => contributorName($row),$pending)];
}

header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
try {
    $state = getenv('HAIL_STATE_DIR');
    $state = $state ? realpath($state) : false;
    if (!$state || !is_dir($state) || !is_writable($state) || !chdir($state)) fail(503, 'خدمة الرحلات غير مهيأة.');
    umask(0077);
    $db = new PDO('sqlite:' . $state . '/hail.sqlite', options: [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    $db->exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
    if ((int)$db->query('PRAGMA user_version')->fetchColumn() < 2) {
        $db->exec('PRAGMA journal_mode=WAL;');
        $db->exec('BEGIN IMMEDIATE');
        try {
            if ((int)$db->query('PRAGMA user_version')->fetchColumn() < 2) {
                $db->exec(file_get_contents(__DIR__ . '/trips.sql'));
                $columns = $db->query('PRAGMA table_info(place_ratings)')->fetchAll(PDO::FETCH_COLUMN, 1);
                if (!in_array('updated', $columns, true)) {
                    $db->exec('ALTER TABLE place_ratings ADD COLUMN updated INTEGER NOT NULL DEFAULT 0');
                }
                $db->exec('CREATE INDEX IF NOT EXISTS place_ratings_updated ON place_ratings(updated DESC)');
                $db->exec('CREATE INDEX IF NOT EXISTS place_comments_created ON place_comments(created DESC)');
                $db->exec('PRAGMA user_version=2;');
            }
            $db->exec('COMMIT');
        } catch (Throwable $error) {
            $db->exec('ROLLBACK');
            throw $error;
        }
    }
    if ((int)$db->query('PRAGMA user_version')->fetchColumn() < 3) {
        $db->exec('BEGIN IMMEDIATE');
        try {
            if ((int)$db->query('PRAGMA user_version')->fetchColumn() < 3) communitySchema($db);
            $db->exec('PRAGMA user_version=3; COMMIT;');
        } catch (Throwable $error) {
            $db->exec('ROLLBACK');
            throw $error;
        }
    }
    if ((int)$db->query('PRAGMA user_version')->fetchColumn() < 4) {
        $db->exec('BEGIN IMMEDIATE');
        try {
            if ((int)$db->query('PRAGMA user_version')->fetchColumn() < 4) {
                $db->exec('CREATE TABLE IF NOT EXISTS community_place_edits (place TEXT PRIMARY KEY, data TEXT NOT NULL)');
                $db->exec('PRAGMA user_version=4');
            }
            $db->exec('COMMIT');
        } catch (Throwable $error) {
            $db->exec('ROLLBACK');
            throw $error;
        }
    }
    if ((int)$db->query('PRAGMA user_version')->fetchColumn() < 5) {
        $db->exec('BEGIN IMMEDIATE');
        try {
            if ((int)$db->query('PRAGMA user_version')->fetchColumn() < 5) {
                foreach (['place_comments','place_proposals','place_ratings'] as $table) {
                    $db->exec("ALTER TABLE $table ADD COLUMN display_name TEXT NOT NULL DEFAULT ''");
                }
                foreach (['place_comments','place_proposals'] as $table) {
                    $db->exec("ALTER TABLE $table ADD COLUMN contact_email TEXT NOT NULL DEFAULT ''");
                }
                $db->exec('PRAGMA user_version=5');
            }
            $db->exec('COMMIT');
        } catch (Throwable $error) {
            $db->exec('ROLLBACK');
            throw $error;
        }
    }
    if ((int)$db->query('PRAGMA user_version')->fetchColumn() < 6) {
        $db->exec('BEGIN IMMEDIATE');
        try {
            if ((int)$db->query('PRAGMA user_version')->fetchColumn() < 6) {
                $db->exec("ALTER TABLE place_proposals ADD COLUMN region TEXT NOT NULL DEFAULT 'hail'");
                $db->exec('PRAGMA user_version=6');
            }
            $db->exec('COMMIT');
        } catch (Throwable $error) {
            $db->exec('ROLLBACK');
            throw $error;
        }
    }
    $action = $_GET['action'] ?? '';
    $method = $_SERVER['REQUEST_METHOD'];
    if ($method === 'GET' && $action === 'stream') streamTrip($db, $state, member($db));
    if ($action === 'admin') admin($db,$state,$method);
    if ($method === 'GET' && $action === 'community') reply(publicCommunity($db));
    if ($method === 'GET' && $action === 'contributions') {
        $author = reviewUser($db,false);
        $items = query($db, "SELECT * FROM (SELECT place, 'rating' kind, rating value, updated time, author, '' name, 'approved' status, display_name FROM place_ratings
            UNION ALL SELECT place, 'comment', comment, created, author, place_name, status, display_name FROM place_comments
                WHERE status='approved' OR author=?
            UNION ALL SELECT CASE WHEN status='approved' THEN 'managed-'||id ELSE '' END, 'proposal', note, created, author, name, status, display_name FROM place_proposals
                WHERE status='approved' OR author=?
            ) ORDER BY status<>'approved' DESC,time DESC LIMIT 100",[$author,$author])->fetchAll();
        foreach ($items as &$item) {
            $item['alias']=contributorName($item);
            unset($item['author'],$item['display_name']);
        }
        unset($item);
        reply(['items'=>$items]);
    }
    if ($method === 'GET' && $action === 'review') reply(reviews($db, placeId($_GET['place'] ?? null), reviewUser($db, false)));
    if ($method !== 'POST' || stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) {
        fail(405, 'طريقة الطلب غير مدعومة.');
    }
    $body = file_get_contents('php://input', length: 16385);
    if (strlen($body) > 16384) fail(413, 'الطلب كبير جدًا.');
    try { $input = json_decode($body, true, flags: JSON_THROW_ON_ERROR); }
    catch (JsonException) { fail(400, 'الطلب غير صالح.'); }
    if (!is_array($input)) fail(400, 'الطلب غير صالح.');

    if ($action === 'metrics') {
        $metric = $input['metric'] ?? null;
        if (!is_string($metric) || (!in_array($metric,METRICS,true) &&
            !(str_starts_with($metric,'category:') && isset(CATEGORY_METRICS[substr($metric,9)])) &&
            !(str_starts_with($metric,'category:custom:') && strlen($metric) <= 260 &&
                query($db,'SELECT 1 FROM community_categories WHERE name=?',[substr($metric,16)])->fetchColumn()))) {
            fail(422,'الإحصاء غير صالح.');
        }
        if (quota($db,'metrics',60,100)) {
            $day = (new DateTimeImmutable('now',new DateTimeZone('Asia/Riyadh')))->format('Y-m-d');
            query($db,'INSERT INTO community_metrics VALUES (?,?,1) ON CONFLICT(day,metric) DO UPDATE SET count=count+1',
                [$day,$metric]);
        }
        reply(['ok'=>true]);
    }
    if ($action === 'proposal') {
        guardCommunity($db,$input);
        $name = cleanText($input['name'] ?? null, 80);
        $note = $input['note'] ?? '';
        $note = $note === '' ? '' : cleanText($note, 500);
        $point = coordinates($input['point'] ?? null);
        [$displayName,$email] = contributionContact($input);
        $author = reviewUser($db, true);
        $region = mapRegion($input['region'] ?? 'hail');
        query($db, 'INSERT INTO place_proposals (author,name,note,point,created,display_name,contact_email,region) VALUES (?,?,?,?,?,?,?,?)',
            [$author, $name, $note, encode($point), time(), $displayName, $email, $region]);
        reply(['ok' => true], 201);
    }

    if ($action === 'review') {
        $place = placeId($input['place'] ?? null);
        guardCommunity($db,$input);
        $hasRating = array_key_exists('rating',$input);
        $hasComment = array_key_exists('comment',$input);
        if (!$hasRating && !$hasComment) fail(422,'اختر تقييمًا أو اكتب تعليقًا.');
        $rating = $input['rating'] ?? null;
        if ($hasRating && (!is_int($rating) || $rating < 1 || $rating > 5)) fail(422,'اختر من نجمة إلى خمس نجوم.');
        $comment = $hasComment ? cleanText($input['comment'],500) : '';
        $name = ($input['name'] ?? '') === '' ? '' : cleanText($input['name'],190);
        [$displayName,$email] = contributionContact($input);
        $author = reviewUser($db,true);
        $db->exec('BEGIN IMMEDIATE');
        try {
            if ($hasComment) {
                $posted = (int)query($db, 'SELECT MAX(created) FROM place_comments WHERE place=? AND author=?', [$place,$author])->fetchColumn();
                if (time() - $posted < 5) fail(429,'انتظر قليلًا قبل إرسال تعليق آخر.');
                query($db,"INSERT INTO place_comments (place,author,comment,created,status,place_name,display_name,contact_email)
                    VALUES (?,?,?,?,'pending',?,?,?)",[$place,$author,$comment,time(),$name,$displayName,$email]);
            }
            if ($hasRating) {
                query($db,"INSERT INTO place_ratings (place,author,rating,updated,display_name) VALUES (?,?,?,?,?)
                    ON CONFLICT(place,author) DO UPDATE SET rating=excluded.rating,updated=excluded.updated,
                    display_name=COALESCE(NULLIF(excluded.display_name,''),place_ratings.display_name)",
                    [$place,$author,$rating,time(),$displayName]);
            }
            $db->exec('COMMIT');
        } catch (Throwable $error) {
            $db->exec('ROLLBACK');
            throw $error;
        }
        reply(reviews($db, $place, $author));
    }

    if ($action === 'create' || $action === 'join') {
        $name = cleanText($input['name'] ?? null, 50);
        $id = $action === 'create' ? token() : ($input['invite'] ?? null);
        if (!isToken($id)) fail(404, 'رابط الدعوة غير صالح.');
        $role = $action === 'create' ? 'owner' : 'member';
        $creationKey = $role === 'owner' ? ($input['creation_key'] ?? null) : null;
        if ($creationKey !== null && !isToken($creationKey)) fail(422, 'معرّف إنشاء الرحلة غير صالح.');
        $credential = $creationKey ?? token();
        $memberId = bin2hex(random_bytes(12));
        $db->exec('BEGIN IMMEDIATE');
        try {
            if ($role === 'owner') {
                if ($creationKey !== null) {
                    $previous = query($db, 'SELECT id,trip FROM trip_members WHERE credential=? AND role=?',
                        [hash('sha256', $creationKey), 'owner'])->fetch();
                    if ($previous) {
                        $existing = snapshot($db, $previous['trip']);
                        $db->exec('COMMIT');
                        reply(['invite' => $previous['trip'], 'credential' => $credential,
                            'id' => $previous['id'], 'role' => 'owner', 'trip' => $existing], 201);
                    }
                }
                $stops = $input['stops'] ?? null;
                if (!is_array($stops) || !array_is_list($stops) || count($stops) < 2 || count($stops) > 12) {
                    fail(422, 'أضف محطتين إلى ١٢ محطة.');
                }
                query($db, 'DELETE FROM trips WHERE expires<=?', [time()]);
                query($db, 'INSERT INTO trips (id,title,stops,expires) VALUES (?,?,?,?)',
                    [$id, cleanText($input['title'] ?? null, 80), encode(array_map('stopPoint', $stops)), time() + 86400]);
            } else {
                $trip = snapshot($db, $id);
                if (count($trip['members']) >= 16) fail(409, 'اكتمل عدد المشاركين.');
            }
            query($db, 'INSERT INTO trip_members (id,trip,credential,name,role) VALUES (?,?,?,?,?)',
                [$memberId, $id, hash('sha256', $credential), $name, $role]);
            $db->exec('COMMIT');
        } catch (Throwable $error) {
            $db->exec('ROLLBACK');
            throw $error;
        }
        notify($state, $id);
        reply(['invite' => $id, 'credential' => $credential, 'id' => $memberId, 'role' => $role, 'trip' => snapshot($db, $id)], 201);
    }

    $member = member($db);
    $id = $member['trip'];
    if ($action === 'location') {
        $point = coordinates($input['point'] ?? null);
        $updated = query($db, 'UPDATE trip_members SET location=?, located_at=? WHERE id=? AND (located_at IS NULL OR located_at<=?) AND EXISTS (SELECT 1 FROM trips WHERE id=trip_members.trip AND active<json_array_length(stops))',
            [encode($point), time(), $member['id'], time() - 3])->rowCount();
        if (!$updated) reply(['ok' => true]);
    } elseif ($action === 'rename') {
        $name = cleanText($input['name'] ?? null, 50);
        query($db, 'UPDATE trip_members SET name=? WHERE id=?', [$name, $member['id']]);
    } elseif ($action === 'stop') {
        query($db, 'UPDATE trip_members SET location=NULL, located_at=NULL WHERE id=?', [$member['id']]);
    } elseif ($action === 'meeting' || $action === 'advance') {
        if ($member['role'] !== 'owner') fail(403, 'هذا الإجراء لمنظم الرحلة.');
        $trip = snapshot($db, $id);
        if ($trip['active'] >= count($trip['stops'])) fail(409, 'الرحلة منتهية.');
        if ($action === 'meeting') {
            $point = $input['meeting'] ?? null;
            query($db, 'UPDATE trips SET meeting=? WHERE id=? AND active<json_array_length(stops)', [$point === null ? null : encode(stopPoint($point)), $id]);
        } else {
            if (($input['active'] ?? null) !== $trip['active']) fail(409, 'تغيّرت المحطة بالفعل.');
            $db->exec('BEGIN IMMEDIATE');
            try {
                $updated = query($db, 'UPDATE trips SET active=active+1,meeting=NULL WHERE id=? AND active=?',
                    [$id, $trip['active']])->rowCount();
                if (!$updated) fail(409, 'تغيّرت المحطة بالفعل.');
                if ($trip['active'] + 1 >= count($trip['stops'])) {
                    query($db, 'UPDATE trip_members SET location=NULL,located_at=NULL WHERE trip=?', [$id]);
                }
                $db->exec('COMMIT');
            } catch (Throwable $error) {
                $db->exec('ROLLBACK');
                throw $error;
            }
        }
    } else {
        fail(404, 'الإجراء غير متاح.');
    }
    notify($state, $id);
    reply(['ok' => true]);
} catch (HttpError $error) {
    reply(['error' => $error->getMessage()], $error->getCode());
} catch (Throwable $error) {
    error_log('HAIL SQLite API: ' . get_class($error));
    reply(['error' => 'تعذر إتمام الطلب.'], 500);
}
