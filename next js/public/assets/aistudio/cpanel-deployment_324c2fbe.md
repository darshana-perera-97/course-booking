# cPanel VPS Deployment Checklist

## VPS prerequisites

- cPanel/WHM VPS with root/administrator access or provider support.
- PHP 8.3+ selected for the application via MultiPHP/PHP-FPM.
- Required Laravel extensions: Ctype, cURL, DOM, Fileinfo, Filter, Hash, Mbstring, OpenSSL, PCRE, PDO, Session, Tokenizer and XML; verify additional extension needs from installed Composer packages.
- SSH access and Composer available to the deployment user.
- MySQL 8 or compatible MariaDB using InnoDB.
- Node.js/npm on the build machine or CI only; production does not need Node to serve a static React build.
- Cron access, SMTP provider and valid SSL certificate.

## Recommended layout

```text
/home/ACCOUNT/
  apps/alhayat-api/        # Laravel app root (not public)
  apps/alhayat-api/public  # configured web document root or carefully mapped public directory
  public_html/             # React static build, or site root with API proxy/rewrite
```

Prefer a dedicated subdomain such as `booking.alhayatlanguages.com` with its document root mapped to Laravel `public/`. If Apache/cPanel configuration allows only a standard account layout, keep the Laravel root outside `public_html` and expose only the contents of `public/`. Never expose `.env`, `vendor`, `storage`, logs, backups or source files through the web root.

## Deployment steps

1. Create least-privilege database and database user.
2. Create the Laravel 13 app and install dependencies with Composer.
3. Copy migrations/seeder, configure `.env`, set `APP_ENV=production`, `APP_DEBUG=false`, database, mail, URL and timezone.
4. Set permissions for `storage/` and `bootstrap/cache/`; do not make the whole application world-writable.
5. Run `php artisan migrate --force` and seed the approved catalogue.
6. Build React with `npm ci && npm run build`; deploy only `dist/` static assets.
7. Configure SPA fallback only for frontend paths; keep API and webhook routes routed to Laravel.
8. Add Cron entry (adjust path and PHP binary to the actual host):

```cron
* * * * * /usr/local/bin/php /home/ACCOUNT/apps/alhayat-api/artisan schedule:run >> /dev/null 2>&1
```

9. Configure transactional SMTP and test delivery/SPF/DKIM/DMARC.
10. Enable TLS, security headers, firewall/rate limiting, backups and monitoring.
11. Validate database restore and deployment rollback before launch.

## cPanel-specific checks to perform before build completion

- Confirm the exact PHP 8.3+ binary used by both web requests and cron.
- Confirm SSH and Composer access; cPanel's official Composer guidance requires SSH access.
- Confirm PHP-FPM and all required extensions.
- Confirm database engine/version and InnoDB.
- Confirm memory, CPU, disk I/O, PHP-FPM worker and DB connection limits.
- Confirm cron frequency and whether the host kills long-running PHP processes.
- Confirm whether subdomain document root and Apache rewrite changes are permitted.

A single minute Cron task is adequate for expired-hold cleanup because the reservation service itself will always verify expiry under a transaction. Cron is not relied upon for last-seat correctness.
