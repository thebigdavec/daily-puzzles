"""Weekly, read-only checks of the published Daily Puzzles catalogue."""
import http.client
import ipaddress
import json
import os
import socket
import ssl
import sys
import time
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, HTTPSHandler, Request, build_opener, urlopen

CATALOGUE = 'https://n8n.davesroyorbison.com/webhook/daily-puzzles-v1'
TLS = ssl.create_default_context()
if not TLS.get_ca_certs() and Path('/etc/ssl/cert.pem').exists():
    TLS.load_verify_locations('/etc/ssl/cert.pem')
REPORT = Path(os.environ.get('RUNNER_TEMP', '/tmp')) / 'daily-puzzles-links.txt'


def inspect_url(url):
    parts = urlsplit(url)
    if parts.scheme not in ('http', 'https') or not parts.hostname or parts.username is not None:
        raise ValueError('Invalid puzzle link')
    secure = parts.scheme == 'https'
    port = 443 if secure else 80
    if parts.port not in (None, port):
        raise ValueError('Non-standard port')

    # Connect to the exact address checked. Validate every redirect separately.
    address = socket.gethostbyname(parts.hostname)
    if not ipaddress.ip_address(address).is_global or ipaddress.ip_address(address).is_multicast:
        raise ValueError('Non-public address')
    connection = http.client.HTTPConnection(parts.hostname, port, timeout=10)
    try:
        connection.sock = socket.create_connection((address, port), timeout=10)
        if secure:
            connection.sock = TLS.wrap_socket(
                connection.sock, server_hostname=parts.hostname)
        path = parts.path or '/'
        if parts.query:
            path += '?' + parts.query
        connection.request('GET', path, headers={'User-Agent': 'DailyPuzzles-LinkCheck/1.0'})
        with connection.getresponse() as response:
            return response.status, response.getheader('Location'), response.getheader('Retry-After')
    finally:
        connection.close()


def path_key(path):
    return path.removesuffix('/index.html').rstrip('/')


def retry_delay(value):
    if not value:
        return 10
    try:
        seconds = int(value) if value.isdigit() else parsedate_to_datetime(value).timestamp() - time.time()
        # Defer long cooldowns to the next run instead of retrying too soon.
        return max(10, seconds) if seconds <= 60 else None
    except (ValueError, TypeError, OverflowError):
        return 10


def check(url, inspect=inspect_url, wait=time.sleep):
    original = urlsplit(url)
    moved = False
    retried = False
    for _ in range(5):
        status, location, retry_after = inspect(url)
        if not retried and (status in (403, 429) or status >= 500):
            delay = retry_delay(retry_after)
            if delay is not None:
                wait(delay)
                retried = True
                status, location, _ = inspect(url)
        if 200 <= status < 300:
            return 'Redirected to a different address' if moved else None
        if status not in (301, 302, 303, 307, 308) or not location:
            if status in (403, 429):
                return f'Automated check blocked (HTTP {status}). Try in a browser.'
            return f'HTTP {status}'
        url = urljoin(url, location)
        target = urlsplit(url)
        moved |= (target.hostname != original.hostname or
                  path_key(target.path) != path_key(original.path) or
                  target.query != original.query)
    return 'Too many redirects'


def check_catalogue():
    request = Request(CATALOGUE, data=b'{"action":"list"}', headers={'Content-Type': 'text/plain'})
    with urlopen(request, timeout=15, context=TLS) as response:
        data = json.load(response)
    if not data.get('ok') or not data.get('games'):
        raise ValueError('Catalogue unavailable')
    deadline = time.monotonic() + 600
    findings = []
    blocked = []
    for index, game in enumerate(data['games']):
        if time.monotonic() >= deadline:
            findings.append(f"Time limit reached. {len(data['games']) - index} puzzles were not checked.")
            break
        url = game['url']
        try:
            issue = check(url)
        except (ValueError, OSError, http.client.HTTPException):
            issue = 'Unable to connect or verify this address'
        if issue:
            group = blocked if issue.startswith('Automated') else findings
            group.append(f"{game['name']} — {issue}\n{url}")
    if blocked:
        print(f'{len(blocked)} automated check(s) blocked. Availability is inconclusive.')
        if not os.getenv('RUNNER_TEMP'):
            print('\n'.join(blocked))
    if len(blocked) == len(data['games']):
        return ['No puzzle could be checked. All sites blocked automated requests.']
    return findings + blocked if findings else []


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def notify():
    token = os.environ.get('PUZZLES_ALERT_TOKEN')
    if not token:
        raise RuntimeError('Missing PUZZLES_ALERT_TOKEN. No email was sent.')
    report = REPORT.read_text() if REPORT.exists() else 'The link check could not run.'
    request = Request('https://n8n.davesroyorbison.com/webhook/daily-puzzles-links-v1',
                      data=json.dumps({'report': report[:50000]}).encode(),
                      headers={'Content-Type': 'application/json', 'X-Puzzle-Report': token})
    client = build_opener(NoRedirects(), HTTPSHandler(context=TLS))
    with client.open(request, timeout=30) as response:
        if json.load(response).get('sent') is not True:
            raise RuntimeError('The email provider did not confirm delivery to the outgoing queue.')
    print('Report accepted by the email provider.')


if __name__ == '__main__':
    if sys.argv[1:] == ['--notify']:
        notify()
    else:
        try:
            issues = check_catalogue()
        except (ValueError, KeyError, OSError, http.client.HTTPException):
            issues = ['Could not read the shared Library. Check the catalogue service.']
        if issues:
            report = 'Check these results in a browser before making changes.\n\n' + '\n\n'.join(issues)
            if os.getenv('RUNNER_TEMP'):
                REPORT.write_text(report)
                print(f'{len(issues)} item(s) need review. No entries were changed.')
            else:
                print(report)
            sys.exit(1)
        print('No broken or moved links detected among the verifiable entries.')
