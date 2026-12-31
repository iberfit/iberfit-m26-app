import {IBERFIT_MOTION_MODES} from './preferences.js';
import {iberfitShellTranslate} from './i18n-shell.js';
import {escapeHtml} from '../platform/html-escape.js';
export function renderMotionPreferenceControl(preference,{language}={}){
  const text=key=>escapeHtml(iberfitShellTranslate('settings.motion.'+key,{language}));
  const current=IBERFIT_MOTION_MODES.includes(preference)?preference:'auto';
  const options=IBERFIT_MOTION_MODES.map(mode=>`<option value="${mode}"${mode===current?' selected':''}>${text(mode)}</option>`).join('');
  return `<label><strong>${text('title')}</strong><small>${text('copy')}</small><select data-m26-preference="motionMode">${options}</select></label>`;
}
