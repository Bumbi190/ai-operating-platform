from contextlib import nullcontext
from unittest import TestCase
from unittest.mock import Mock, patch
import office_current as office
from office_launcher import RunningOffice

WORLD = office.MAP_PREFIX + 'Omnira_Office_Example'


class CurrentOfficeTests(TestCase):
    def test_only_fixed_uri(self):
        backend = Mock()
        with self.assertRaises(ValueError):
            office.open_world(office.URI + '?map=other', backend)
        backend.lock.assert_not_called()

    @patch('office_current.delivered_world', return_value=WORLD)
    def test_focus_only_playable_delivered_world(self, _world):
        backend = Mock()
        backend.lock.return_value = nullcontext()
        args = [str(office.ENGINE), str(office.PROJECT), WORLD]
        for suffix in ([], ['-game', '-RenderOffscreen'], ['-game', '-unattended']):
            backend.running.return_value = [RunningOffice(10, args + suffix)]
            self.assertEqual(office.open_world(office.URI, backend)['status'], 'busy')
        backend.focus.assert_not_called()
        backend.running.return_value = [RunningOffice(20, args + ['-game', '-dx12'])]
        result = office.open_world(office.URI + '/', backend)
        self.assertEqual((result['status'], result['pid']), ('already_running', 20))
        backend.focus.assert_called_once_with(20)
