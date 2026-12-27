#!/usr/bin/env python3
"""Build a clean Apache install or an update to an existing installation."""

import argparse
from datetime import datetime, timezone
from pathlib import Path
from stat import S_IFREG
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = (
    'index.html', 'trip.html', 'tourism.html', 'updates.html', 'site.css', 'admin.css', 'site.js',
    'data.js', 'atlas.js', 'city-data.js', 'natural-places.js', 'regions.js', 'catalog-data.js', 'admin-catalog.js', 'trip.js', 'home-day.js',
    'install.js', 'release.json', 'app-update.js', 'community-client.js', 'app-icon-192.png', 'app-icon-512.png', 'manifest.webmanifest',
    'robots.txt', 'sitemap.xml', 'weather-alerts.php',
    'cities/index.html',
    'cities/baqaa/index.html', 'cities/ghazalah/index.html', 'cities/riyadh/index.html',
    'cities/buraidah/index.html', 'cities/madinah/index.html', 'cities/makkah/index.html',
    'cities/jeddah/index.html', 'cities/dammam/index.html', 'cities/abha/index.html',
    'cities/tabuk/index.html',
    'cities/qatif/index.html',
    'cities/ras-tanura/index.html',
    'cities/khafji/index.html',
    'cities/abqaiq/index.html',
    'cities/farasan/index.html',
    'cities/hubuna/index.html',
    'cities/al-aqiq/index.html',
    'cities/al-mandaq/index.html',
    'cities/rijal-almaa/index.html',
    'cities/sarat-abidah/index.html',
    'cities/tanomah/index.html',
    'cities/al-namas/index.html',
    'cities/jazan/index.html',
    'cities/sabya/index.html',
    'cities/abu-arish/index.html',
    'cities/samtah/index.html',
    'cities/najran/index.html',
    'cities/sharurah/index.html',
    'cities/khobar/index.html',
    'cities/dhahran/index.html',
    'cities/jubail/index.html',
    'cities/hofuf/index.html',
    'cities/hafar-al-batin/index.html',
    'cities/sakaka/index.html',
    'cities/dumat-al-jandal/index.html',
    'cities/qurayyat/index.html',
    'cities/al-bahah/index.html',
    'cities/baljurashi/index.html',
    'cities/khamis-mushait/index.html',
    'cities/bisha/index.html',
    'cities/muhayil-asir/index.html',
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=('install', 'update'))
    parser.add_argument('output', type=Path)
    args = parser.parse_args()

    files = {name: ROOT / 'preview' / name for name in PUBLIC}
    files.update({f'_hail_private/{name}': ROOT / 'server' / name
                  for name in ('api.php', 'trips.sql', 'community.php', 'admin-view.php')})
    if args.mode == 'install':
        apache = ROOT / 'deploy' / 'apache'
        files.update({
            '.htaccess': apache / 'root.htaccess',
            '_hail_private/.htaccess': apache / 'private.htaccess',
            'api.php': apache / 'api.php',
        })

    contents = {name: path.read_bytes() for name, path in files.items()}
    built_at = datetime.now(timezone.utc).timetuple()[:6]
    with ZipFile(args.output, 'x', compression=ZIP_DEFLATED) as archive:
        for name, data in contents.items():
            entry = ZipInfo(name, built_at)
            entry.create_system = 3
            entry.external_attr = (S_IFREG | 0o644) << 16
            archive.writestr(entry, data, compress_type=ZIP_DEFLATED)

    with ZipFile(args.output) as archive:
        if archive.testzip() is not None:
            raise RuntimeError('Failed ZIP integrity check')
    print(args.output)


if __name__ == '__main__':
    main()
