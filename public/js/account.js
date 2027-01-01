// Signing in, the first-run setup, the profile page, and the light / dark theme.

import { api } from './api.js';
import { clear, confirmDialog, h, toast } from './ui.js';

/** "light" (default), "dark", or "system" (follow the computer). */
export function applyTheme(theme) {
  document.documentElement.dataset.theme = ['dark', 'system'].includes(theme) ? theme : 'light';
}

const field = (label, input) => h('label.field', h('span', label), input);

function authCard(title, intro, form) {
  return h('div.auth-page',
    h('div.auth-card',
      h('div.auth-brand', h('span.pokeball', { 'aria-hidden': 'true' }), h('strong', 'My Pokédex')),
      h('h1', title), h('p.muted', intro), form));
}

/**
 * First start: create the owner profile (an existing collection becomes theirs). `needCode`: a public
 * site asks for the setup code the server's setup script printed.
 */
export function renderSetup(root, onDone, { needCode = false } = {}) {
  const code = h('input', { type: 'text', autocomplete: 'one-time-code', required: true, spellcheck: false });
  const username = h('input', { type: 'text', autocomplete: 'username', required: true, minLength: 3 });
  const display = h('input', { type: 'text', autocomplete: 'nickname', placeholder: 'Shown in the app' });
  const password = h('input', { type: 'password', autocomplete: 'new-password', required: true, minLength: 6 });
  const error = h('p.form-error', { role: 'alert' });
  const form = h('form.form', {
    onsubmit: async (e) => {
      e.preventDefault();
      try {
        const { user } = await api.setup({ username: username.value, display_name: display.value || username.value, password: password.value, ...(needCode ? { setup_code: code.value.trim() } : {}) });
        onDone(user);
      } catch (err) {
        error.textContent = err.message;
      }
    },
  }, needCode ? field('Setup code (shown by the setup script on the server)', code) : '',
  field('Username', username), field('Display name', display), field('Password (6+ characters)', password), error,
  h('button.btn.primary.block', { type: 'submit' }, 'Create my profile'));
  clear(root, authCard('Welcome!', 'Create your profile to start. Any cards already in the app become yours, and you can add profiles for others later.', form));
  username.focus();
}

/** A public site: anyone creates an account of their own (`back`: to the sign-in screen). */
export function renderRegister(root, onDone, back) {
  const username = h('input', { type: 'text', autocomplete: 'username', required: true, minLength: 3 });
  const display = h('input', { type: 'text', autocomplete: 'nickname', placeholder: 'Shown in the app' });
  const password = h('input', { type: 'password', autocomplete: 'new-password', required: true, minLength: 6 });
  const error = h('p.form-error', { role: 'alert' });
  const form = h('form.form', {
    onsubmit: async (e) => {
      e.preventDefault();
      try {
        const { user } = await api.register({ username: username.value, display_name: display.value || username.value, password: password.value });
        onDone(user);
      } catch (err) {
        error.textContent = err.message;
      }
    },
  }, field('Username', username), field('Display name', display), field('Password (6+ characters)', password), error,
  h('button.btn.primary.block', { type: 'submit' }, 'Create my account'),
  h('p.auth-switch', 'Already have one? ', h('button.link', { type: 'button', onclick: back }, 'Sign in')));
  clear(root, authCard('Create an account', 'Your own collection, Sanctuary and battles. Free.', form));
  username.focus();
}

/** Sign in (`signup`: offer "Create an account" too, on a public site). */
export function renderLogin(root, onDone, { signup = false } = {}) {
  const username = h('input', { type: 'text', autocomplete: 'username', required: true });
  const password = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const error = h('p.form-error', { role: 'alert' });
  const form = h('form.form', {
    onsubmit: async (e) => {
      e.preventDefault();
      try {
        const { user } = await api.login({ username: username.value, password: password.value });
        onDone(user);
      } catch (err) {
        error.textContent = err.message;
        password.select();
      }
    },
  }, field('Username', username), field('Password', password), error, h('button.btn.primary.block', { type: 'submit' }, 'Sign in'),
  signup ? h('p.auth-switch', 'New here? ', h('button.link', { type: 'button', onclick: () => renderRegister(root, onDone, () => renderLogin(root, onDone, { signup })) }, 'Create an account')) : '');
  clear(root, authCard('Sign in', 'Each profile has its own collection.', form));
  username.focus();
}

/** The name in the header, with Profile and Sign out. */
export function accountMenu(host, user, { onSignOut, onUserChange = () => {} }) {
  if (!user) return clear(host);
  const dark = () => document.documentElement.dataset.theme === 'dark'
    || (document.documentElement.dataset.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const themeButton = h('button', {
    type: 'button',
    onclick: async () => {
      const theme = dark() ? 'light' : 'dark';
      applyTheme(theme);
      themeButton.textContent = dark() ? '☀️ Light mode' : '🌙 Dark mode';
      try { onUserChange(await api.updateMe({ settings: { theme } })); } catch { /* kept for this visit */ }
    },
  }, dark() ? '☀️ Light mode' : '🌙 Dark mode');
  const menu = h('div.account-menu', { hidden: true },
    h('a', { href: '#/profile', onclick: () => { menu.hidden = true; } }, 'Profile & settings'),
    themeButton,
    h('button', {
      type: 'button',
      onclick: async () => {
        await api.logout().catch(() => {});
        onSignOut();
      },
    }, 'Sign out'));
  const button = h('button.account-button', { type: 'button', 'aria-haspopup': 'true', onclick: () => { menu.hidden = !menu.hidden; } },
    h('span.avatar', (user.display_name || user.username).slice(0, 1).toUpperCase()), h('span.account-name', user.display_name));
  document.addEventListener('click', (e) => { if (!host.contains(e.target)) menu.hidden = true; });
  clear(host, button, menu);
}

// Profile & settings → Download my collection: one ZIP, a folder per card by set, with its official
// data, official picture, flattened 3D Pop-out picture and 3D model (server/collectionExport.js).
// The server gets the data, pictures and models; this page then draws the pop-out pictures
// (exportPopout.js), since only the browser has 3D graphics.
function collectionPanel() {
  const status = h('div', { style: { marginTop: '10px' } });
  const button = h('button.btn.primary', { type: 'button' }, 'Prepare the download');
  const panel = h('section.panel', h('h2', 'Download my collection'),
    h('p.muted', 'Everything about your cards in one ZIP, a folder per card by set (“Set name (CODE)/number Name”): its official card data (attacks, abilities, artist… as card.json, with your copies), the official picture, its 3D Pop-out picture and its Pokémon’s 3D model (.glb).'),
    h('p.small.muted', 'Preparing gets whatever the server doesn’t have yet, then this page draws the pop-out pictures: keep it open until the download button appears. Next time only what changed is redone.'),
    button, status);
  let drawing = null; // { done, total } while this page draws the pop-out pictures
  const list = (title, note, items) => (items?.length ? h('details', h('summary', `${title} (${items.length})`),
    note ? h('p.small.muted', note) : null, h('p.small', items.join(', '))) : null);
  const show = (job) => {
    button.disabled = Boolean(job?.running || drawing);
    if (!job) { clear(status); return; }
    if (job.running) {
      clear(status, h('p.small', job.total ? `Getting your cards’ data, pictures and models: ${job.done} of ${job.total}…` : 'Finding your cards…'),
        job.total ? h('progress', { max: job.total, value: job.done, style: { width: '100%' } }) : null);
      return;
    }
    if (job.error) { clear(status, h('p.small.danger-text', `Couldn’t finish: ${job.error}`)); return; }
    if (drawing) {
      clear(status, h('p.small', `Drawing the 3D Pop-out pictures: ${drawing.done} of ${drawing.total}… (keep this page open)`),
        h('progress', { max: drawing.total || 1, value: drawing.done, style: { width: '100%' } }));
      return;
    }
    const n = (k) => job.items.filter((it) => it[k]).length;
    const cards = job.items.length;
    clear(status,
      h('p', h('strong', `${cards} card${cards === 1 ? '' : 's'}`),
        ` ready: ${n('data')} with official data, ${n('picture')} official pictures, ${n('popout')} pop-out pictures, ${n('model')} 3D models.`),
      cards ? h('p', h('a.btn', { href: '/api/export.zip', download: '' }, '⬇ Download the ZIP')) : null,
      list('No official picture found', 'None of the card sources had a picture of these; try again later.', job.missing.pictures),
      list('No official data found', 'The card sources couldn’t be reached, or don’t have these cards; try again later.', job.missing.data),
      list('No 3D model yet', 'Neither the Pokémon 3D API nor the backup catalogue has these yet.', job.missing.models),
      list('Not linked to an online card', 'Left out: open each one and choose its card.', job.missing.unlinked),
      list('Couldn’t download', null, job.failed));
  };
  const draw = async (job) => {
    const todo = job.items;
    drawing = { done: 0, total: todo.length };
    show(job);
    try {
      const { makePopouts } = await import('./exportPopout.js');
      const { failed } = await makePopouts(todo, { onProgress: (done) => { drawing.done = done; if (panel.isConnected) show(job); } });
      if (failed) toast(`${failed} pop-out picture${failed === 1 ? '' : 's'} couldn’t be drawn; the rest are in the ZIP.`, 'info');
    } catch (err) {
      toast(`The pop-out pictures couldn’t be drawn: ${err.message}`, 'error');
    } finally {
      drawing = null;
      if (panel.isConnected) show(job);
    }
  };
  const poll = async (fresh = false) => {
    if (!panel.isConnected && panel.dataset.started) return; // the page was left
    panel.dataset.started = '1';
    try {
      const { job } = await api.exportJob();
      show(job);
      if (job?.running) setTimeout(() => poll(fresh), 1000);
      else if (fresh && job && !job.error) draw(job);
    } catch { /* offline: try again from the button */ }
  };
  button.addEventListener('click', async () => {
    try { show((await api.startExport()).job); setTimeout(() => poll(true), 800); } catch (err) { toast(err.message, 'error'); }
  });
  poll();
  return panel;
}

// Profile & settings → 3D models: download the model of every Pokémon in the collection to the
// server in one go, then list where each one is kept.
const size = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
function modelsPanel() {
  const status = h('div', { style: { marginTop: '10px' } });
  const button = h('button.btn.primary', { type: 'button' }, 'Download the models for my collection');
  const panel = h('section.panel', h('h2', '3D models'),
    h('p.muted', 'Battles and the Sanctuary download each Pokémon’s 3D model the first time it’s used. Get them all now for the Pokémon in your collection, so they open at once and work offline.'),
    button, status);
  const show = (job) => {
    button.disabled = Boolean(job?.running);
    if (!job) { clear(status); return; }
    if (job.running) {
      clear(status, h('p.small', job.phase === 'finding' ? `Finding the models for your ${job.cards || ''} Pokémon cards…` : `Downloading: ${job.done} of ${job.total}…`),
        job.total ? h('progress', { max: job.total, value: job.done, style: { width: '100%' } }) : null);
      return;
    }
    if (job.error) { clear(status, h('p.small.danger-text', `Couldn’t finish: ${job.error}`)); return; }
    const files = job.items.filter((it) => !it.error).length;
    clear(status,
      h('p', h('strong', `${files} model${files === 1 ? '' : 's'}, ${size(job.bytes)}`),
        ` for ${job.cards} Pokémon card${job.cards === 1 ? '' : 's'} (${job.downloaded} downloaded now, ${job.alreadyHad} already there${job.failed ? `, ${job.failed} failed` : ''}).`),
      h('p.small', 'Kept on the server in ', h('code', job.folder), ', as ', h('code', '<form>/<Pokédex number>.glb'), '.'),
      job.items.length ? h('details', h('summary', `Where each one is (${job.items.length})`),
        h('table.simple-table',
          h('thead', h('tr', h('th', 'Pokémon'), h('th', 'File, in that folder'), h('th', 'From'), h('th.num', 'Size'))),
          h('tbody', job.items.map((it) => h('tr',
            h('td', it.name, it.form !== 'regular' ? h('span.chip', ` ${it.form}`) : ''),
            h('td', h('code', String(it.path ?? `models3d/${it.form}/${it.file}`).replace(/^models3d\//, ''))),
            h('td', it.source === 'made' ? 'Made for this app' : it.source === 'backup' ? 'Backup (Pokémon Champions)' : it.source === 'api' ? 'Pokémon 3D API' : '—'),
            h('td.num', it.error ? h('span.danger-text', it.error) : it.bytes ? size(it.bytes) : '—')))))) : null,
      job.missing.length ? h('details', h('summary', `No 3D model yet (${job.missing.length})`),
        h('p.small.muted', 'Neither the Pokémon 3D API nor the backup catalogue (Nostalgia64’s Pokémon Champions models) has these yet; they fight as their card.'),
        h('p.small', job.missing.join(', '))) : null);
  };
  const poll = async () => {
    if (!panel.isConnected && panel.dataset.started) return; // the page was left
    panel.dataset.started = '1';
    try {
      const { job } = await api.collectionModels();
      show(job);
      if (job?.running) setTimeout(poll, 1000);
    } catch { /* offline: try again from the button */ }
  };
  button.addEventListener('click', async () => {
    try { show((await api.downloadCollectionModels()).job); setTimeout(poll, 800); } catch (err) { toast(err.message, 'error'); }
  });
  poll();
  return panel;
}

// Profile & settings → Card images: the official picture of every card in the collection, downloaded
// to the server (the ones it doesn't have yet), then saved as one ZIP.
function imagesPanel() {
  const status = h('div', { style: { marginTop: '10px' } });
  const button = h('button.btn.primary', { type: 'button' }, 'Get the images for my collection');
  const panel = h('section.panel', h('h2', 'Card images'),
    h('p.muted', 'The official picture of each card in your collection, in one ZIP, by set: “Set name (CODE)/number Name”. Cards whose picture the server doesn’t have yet are downloaded first.'),
    button, status);
  const show = (job) => {
    button.disabled = Boolean(job?.running);
    if (!job) { clear(status); return; }
    if (job.running) {
      clear(status, h('p.small', job.total ? `Getting the images: ${job.done} of ${job.total}…` : 'Finding your cards…'),
        job.total ? h('progress', { max: job.total, value: job.done, style: { width: '100%' } }) : null);
      return;
    }
    if (job.error) { clear(status, h('p.small.danger-text', `Couldn’t finish: ${job.error}`)); return; }
    clear(status,
      h('p', h('strong', `${job.images} image${job.images === 1 ? '' : 's'}, ${size(job.bytes)}`),
        ` (${job.downloaded} downloaded now, ${job.alreadyHad} already there).`),
      job.images ? h('p', h('a.btn', { href: '/api/cards/images.zip', download: '' }, '⬇ Download the ZIP')) : null,
      h('p.small', 'Kept on the server in ', h('code', job.folder), '.'),
      job.noImage.length ? h('details', h('summary', `No picture found (${job.noImage.length})`),
        h('p.small.muted', 'None of the card sources had a picture of these; try again later.'),
        h('p.small', job.noImage.join(', '))) : null,
      job.unlinked.length ? h('details', h('summary', `Not linked to an online card (${job.unlinked.length})`),
        h('p.small.muted', 'Open one and choose its card to get its official picture; your own photo stays.'),
        h('p.small', job.unlinked.join(', '))) : null);
  };
  const poll = async () => {
    if (!panel.isConnected && panel.dataset.started) return; // the page was left
    panel.dataset.started = '1';
    try {
      const { job } = await api.cardImages();
      show(job);
      if (job?.running) setTimeout(poll, 1000);
    } catch { /* offline: try again from the button */ }
  };
  button.addEventListener('click', async () => {
    try { show((await api.getCardImages()).job); setTimeout(poll, 800); } catch (err) { toast(err.message, 'error'); }
  });
  poll();
  return panel;
}

// Profile & settings → Connected programs: keys for other programs that play with this collection
// (server/devices.js). A key is shown once, when it is made.
function devicesPanel(user) {
  const list = h('div');
  const made = h('div', { role: 'status' });
  const name = h('input', { type: 'text', required: true, maxLength: 60, placeholder: 'For example: Unity on my PC' });
  const mayEdit = h('input', { type: 'checkbox' });
  const day = (iso) => new Date(iso).toLocaleDateString();
  const load = async () => {
    const devices = await api.devices();
    clear(list, devices.length ? h('table.simple-table',
      h('thead', h('tr', h('th', 'Program'), h('th', 'Connected'), h('th', 'Last used'), h('th', ''))),
      h('tbody', devices.map((d) => h('tr', h('td', d.name, d.can_edit ? h('span.small.muted', ' · may edit the map') : null), h('td', day(d.created_at)), h('td', d.last_used_at ? day(d.last_used_at) : 'Not yet'),
        h('td', h('button.btn.small.ghost.danger-text', {
          type: 'button',
          onclick: async () => {
            if (!(await confirmDialog(`Disconnect ${d.name}? Its key stops working at once.`, { okLabel: 'Disconnect' }))) return;
            try { await api.deleteDevice(d.id); } catch (err) { toast(err.message, 'error'); }
            clear(made);
            load();
          },
        }, 'Disconnect')))))) : h('p.small.muted', 'None connected.'));
  };
  const form = h('form.form.inline-form', {
    onsubmit: async (e) => {
      e.preventDefault();
      try {
        const { device, key } = await api.addDevice(name.value, mayEdit.checked);
        name.value = '';
        mayEdit.checked = false;
        const shown = h('input.device-key', { type: 'text', readOnly: true, value: key, 'aria-label': `Key for ${device.name}`, onfocus: () => shown.select() });
        clear(made, h('p', `Key for ${device.name}. Copy it now: it won’t be shown again.`),
          h('div.field-row', shown, h('button.btn', {
            type: 'button',
            onclick: async () => { try { await navigator.clipboard.writeText(key); toast('Copied', 'success'); } catch { shown.select(); toast('Press Ctrl+C to copy it', 'info'); } },
          }, 'Copy')));
        load();
      } catch (err) { toast(err.message, 'error'); }
    },
  }, field('Name of the program', name), user.is_owner ? h('label.check', mayEdit, ' May edit the map and arenas') : null, h('button.btn', { type: 'submit' }, 'Make a key'));
  load().catch((err) => clear(list, h('p.small.danger-text', err.message)));
  return h('section.panel.devices', h('h2', 'Connected programs'),
    h('p.muted', 'A game on this PC can ask to connect by itself. For other programs, make a key here. Either way it can read your Pokémon, the Sanctuary’s map and the arenas. It can’t see prices, notes or photos, and it can’t change anything, unless you let it edit the map.'),
    list, form, made);
}

/** #/connect/<code>: a game on this PC asks for your Pokémon (server/pairing.js). */
export async function renderConnect(root, { user, code }) {
  const done = (title, text) => clear(root, h('div.empty', { role: 'status' }, h('h2', title), h('p.muted', text), h('a.btn', { href: '#/' }, 'To your collection')));
  let asking;
  try { asking = await api.pairing(code); } catch (err) { return done('Nothing to connect', err.message); }
  const mayEdit = h('input', { type: 'checkbox' });
  const answer = async (allow) => {
    try {
      await api.answerPairing(asking.code, allow, mayEdit.checked);
      if (allow) done('Connected', `Go back to ${asking.name}: it carries on by itself. You can disconnect it in your profile, under Connected programs.`);
      else done('Not connected', `${asking.name} was told no.`);
    } catch (err) { done('Nothing to connect', err.message); }
  };
  clear(root, h('section.panel.connect', h('h2', `Connect ${asking.name}?`),
    h('p', 'The game should show this code now:'), h('p.connect-code', asking.code),
    h('p.muted', 'If it shows another code, or you didn’t just start it yourself, say no.'),
    h('p.muted', `It will see ${user.display_name || user.username}’s Pokémon, the Sanctuary’s map and the arenas. It won’t see prices, notes or photos.`),
    user.is_owner ? h('label.check', mayEdit, ' It may also edit the map and arenas') : null,
    h('div.btn-row', h('button.btn.primary', { type: 'button', onclick: () => answer(true) }, 'Connect'), h('button.btn', { type: 'button', onclick: () => answer(false) }, 'No'))));
}

export async function renderProfile(root, { user, onUserChange }) {
  const display = h('input', { type: 'text', value: user.display_name });
  const theme = h('select', h('option', { value: 'light' }, 'Light'), h('option', { value: 'dark' }, 'Dark'), h('option', { value: 'system' }, 'Match my computer'));
  theme.value = user.settings?.theme ?? 'light';
  theme.addEventListener('change', async () => {
    applyTheme(theme.value);
    onUserChange(await api.updateMe({ settings: { theme: theme.value } }));
  });
  const heic = h('input', { type: 'checkbox', checked: user.settings?.convertHeic !== false });
  heic.addEventListener('change', async () => onUserChange(await api.updateMe({ settings: { convertHeic: heic.checked } })));
  const saveName = h('form.form', {
    onsubmit: async (e) => {
      e.preventDefault();
      try {
        onUserChange(await api.updateMe({ display_name: display.value }));
        toast('Saved', 'success');
      } catch (err) { toast(err.message, 'error'); }
    },
  }, field('Display name', display), h('button.btn', { type: 'submit' }, 'Save name'));

  const current = h('input', { type: 'password', autocomplete: 'current-password' });
  const next = h('input', { type: 'password', autocomplete: 'new-password', minLength: 6 });
  const passwordForm = h('form.form', {
    onsubmit: async (e) => {
      e.preventDefault();
      try {
        await api.updateMe({ current_password: current.value, new_password: next.value });
        current.value = next.value = '';
        toast('Password changed. Other devices have been signed out.', 'success');
      } catch (err) { toast(err.message, 'error'); }
    },
  }, field('Current password', current), field('New password (6+ characters)', next), h('button.btn', { type: 'submit' }, 'Change password'));

  const profiles = h('div');
  const loadProfiles = async () => {
    const { users } = await api.users();
    const username = h('input', { type: 'text', required: true, minLength: 3 });
    const name = h('input', { type: 'text' });
    const password = h('input', { type: 'password', required: true, minLength: 6, autocomplete: 'new-password' });
    clear(profiles,
      h('table.simple-table',
        h('thead', h('tr', h('th', 'Profile'), h('th', 'Username'), h('th.num', 'Cards'), h('th', ''))),
        h('tbody', users.map((u) => h('tr',
          h('td', u.display_name, u.is_owner ? h('span.chip', ' owner') : ''),
          h('td', u.username),
          h('td.num', u.cards),
          h('td', !u.is_owner && h('button.btn.small.ghost.danger-text', {
            type: 'button',
            onclick: async () => {
              if (!(await confirmDialog(`Delete ${u.display_name}'s profile and their whole collection (${u.cards} cards)? This can't be undone.`))) return;
              await api.deleteUser(u.id);
              loadProfiles();
            },
          }, 'Delete')))))),
      h('form.form.inline-form', {
        onsubmit: async (e) => {
          e.preventDefault();
          try {
            await api.addUser({ username: username.value, display_name: name.value || username.value, password: password.value });
            toast('Profile added', 'success');
            loadProfiles();
          } catch (err) { toast(err.message, 'error'); }
        },
      }, h('h3', 'Add a profile'), h('div.field-row', field('Username', username), field('Display name', name), field('Password', password)),
      h('button.btn.primary', { type: 'submit' }, 'Add profile')));
  };

  clear(root,
    h('div.page-head', h('h1', 'Profile & settings'), h('p.muted', `Signed in as ${user.username}.`)),
    h('section.panel', h('h2', 'Appearance'), field('Theme', theme)),
    h('section.panel', h('h2', 'Adding cards'),
      h('label.check', heic, ' Convert iPhone HEIC photos to JPEG automatically'),
      h('p.small.muted', 'Browsers other than Safari can’t open HEIC photos. With this on, they are converted in your browser before the cards are found (it takes a few seconds per photo).')),
    collectionPanel(),
    modelsPanel(),
    imagesPanel(),
    devicesPanel(user),
    h('section.panel', h('h2', 'Your profile'), saveName),
    h('section.panel', h('h2', 'Password'), passwordForm),
    user.is_owner && h('section.panel', h('h2', 'Profiles'), h('p.muted', 'Everyone gets their own collection. Only you (the owner) can add or remove profiles.'), profiles),
    user.is_owner && h('section.panel', h('h2', 'Scanner tests'),
      h('p.muted', 'Mark the cards in a few of your own photos, to measure how well the scanner does on photos like yours.'),
      h('a.btn', { href: '#/scan-tests' }, 'Open scanner tests')));
  if (user.is_owner) loadProfiles();
}
