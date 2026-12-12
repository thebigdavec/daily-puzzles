import io
import json
import unittest
from unittest.mock import patch

from backend import check_links as links


class LinkChecks(unittest.TestCase):
    def test_slow_run_reports_unchecked_puzzles_before_email_step(self):
        data = b'{"ok":true,"games":[{"url":"https://a.org","name":"A"},{"url":"https://b.org","name":"B"}]}'
        with patch.object(links, 'urlopen', return_value=io.BytesIO(data)), \
                patch.object(links.time, 'monotonic', side_effect=[0, 10, 601]), \
                patch.object(links, 'check', return_value='HTTP 404') as check:
            issues = links.check_catalogue()
            self.assertEqual(check.call_count, 1)
            self.assertIn('HTTP 404', issues[0])
            self.assertIn('1 puzzle', issues[1])

    def test_working_and_redirected(self):
        site = 'https://example.org/puzzle'
        self.assertIsNone(links.check(site, lambda url: (200, None, None)))
        for location, moved in [('/puzzle/', False), ('/puzzle/index.html', False), ('/other', True), ('https://elsewhere.org/', True)]:
            replies = iter([(301, location, None), (200, None, None)])
            self.assertEqual(bool(links.check(site, lambda url: next(replies))), moved)

    def test_blocked_is_distinct_from_missing(self):
        self.assertIn('blocked', links.check('https://example.org', lambda url: (403, None, None), wait=lambda _: None))
        self.assertIn('404', links.check('https://example.org', lambda url: (404, None, None)))
        self.assertIn('redirects', links.check('https://example.org', lambda url: (302, '/', None)))

    def test_waits_once_then_rechecks_a_temporary_block(self):
        for status, header, delay in [(403, None, 10), (429, '20', 20), (503, '3', 10)]:
            waits = []
            replies = iter([(status, None, header), (200, None, None)])
            self.assertIsNone(links.check('https://example.org', lambda url: next(replies), waits.append))
            self.assertEqual(waits, [delay])
        self.assertIsNone(links.retry_delay('3600'))

    def test_challenges_do_not_hide_a_fully_blocked_run_or_a_login_requirement(self):
        self.assertEqual(links.check('https://example.org', lambda url: (401, None, None)), 'HTTP 401')
        data = b'{"ok":true,"games":[{"url":"https://a.org","name":"A"},{"url":"https://b.org","name":"B"}]}'
        blocked = 'Automated check blocked (HTTP 403)'
        for second, expected in [(None, 0), (blocked, 1), ('HTTP 404', 2)]:
            with patch.object(links, 'urlopen', return_value=io.BytesIO(data)), \
                    patch.object(links, 'check', side_effect=[blocked, second]), patch('builtins.print'):
                self.assertEqual(len(links.check_catalogue()), expected)

    def test_private_addresses_are_never_requested(self):
        with patch('socket.create_connection') as connect:
            for url in ['http://127.0.0.1/', 'file:///etc/hosts', 'https://user:pass@example.com']:
                with self.assertRaises(ValueError):
                    links.inspect_url(url)
            connect.assert_not_called()

    def test_report_uses_only_the_authenticated_endpoint_and_checks_provider_confirmation(self):
        with patch.dict(links.os.environ, PUZZLES_ALERT_TOKEN='test'), \
                patch.object(links, 'REPORT') as report, patch.object(links, 'build_opener') as client:
            report.read_text.return_value = 'Missing puzzle'
            send = client.return_value.open
            send.return_value = io.BytesIO(b'{"sent":true}')
            with patch('builtins.print'):
                links.notify()
            request = send.call_args.args[0]
            self.assertEqual(request.full_url, 'https://n8n.davesroyorbison.com/webhook/daily-puzzles-links-v1')
            self.assertEqual(request.get_header('X-puzzle-report'), 'test')
            self.assertEqual(json.loads(request.data), {'report': 'Missing puzzle'})
            send.return_value = io.BytesIO(b'{"sent":false}')
            with self.assertRaises(RuntimeError):
                links.notify()
            self.assertEqual(send.call_count, 2)

    def test_report_requires_credentials_and_never_follows_a_redirect(self):
        with patch.dict(links.os.environ, clear=True), self.assertRaises(RuntimeError):
            links.notify()
        self.assertIsNone(links.NoRedirects().redirect_request())
