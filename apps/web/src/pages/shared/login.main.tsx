import './login-styles.css';
import { mountPage } from '../../shared/mount';
import { PORTALS, type Portal } from '../../shared/portal-host';
import { LoginApp } from './LoginApp';

/** Each portal's login.html sets <html data-portal="...">; the page signs in that role only. */
const requested = document.documentElement.dataset.portal;
const portal: Portal = (PORTALS as readonly string[]).includes(requested || '') ? (requested as Portal) : 'student';

mountPage(() => <LoginApp portal={portal} />, { pwa: true });
