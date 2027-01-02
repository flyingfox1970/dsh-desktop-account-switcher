// dsh-desktop-account-switcher — browser half (client plugin module).
//
// Adds an "账号切换 / Account switcher" page to the DSH Web settings panel
// (`settings.section`, id `dsh-desktop-account-switcher`). It talks to the host half
// through same-origin JSON routes (`/__dsh-desktop-account-switcher/*`): save the
// current sign-in as a named snapshot, switch, rename, delete, sign out.
//
// Copy is localized: every visible string comes from `MESSAGES` (Chinese and
// English) and is registered into the Host locale namespace, so the page
// follows the Host language and re-registers its tab label on a switch.
//
// Client plugin entry: exports a Cordis plugin (`apply` + `inject`); the loader
// wrapper (`window.__ModuleLoader__.load`) resolves `react` through the module
// table and calls `apply` once the `slots` service is available.
window.__ModuleLoader__.load({
  id: 'dsh-desktop-account-switcher',
  factory: (require) => {
    var module = { exports: {} };
    module.exports;
    //#region lib/client.js
    const React = require('react');
    const h = React.createElement;
    /* 侧边栏菜单要渲染到 body 才能不被侧边栏裁切；模块表缺 react-dom 时退回内联渲染。 */
    const ReactDOM = (() => {
      try {
        return require('react-dom');
      } catch {
        return null;
      }
    })();

    /** Locale namespace this plugin registers its dictionaries under. */
    const NS = 'dsh-desktop-account-switcher';

    /** Route prefix owned by the host half. */
    const ROUTE_PREFIX = '/__dsh-desktop-account-switcher/';

    /** Every visible string, as `key: [zh, en]`. */
    const MESSAGES = {
      nav: ['账号切换', 'Account switcher'],
      currentTitle: ['当前登录', 'Current sign-in'],
      signedIn: ['已登录 DeepSeek 账号', 'Signed in to a DeepSeek account'],
      signedOut: ['未登录', 'Not signed in'],
      signOut: ['退出登录', 'Sign out'],
      saveTitle: ['保存当前登录', 'Save this sign-in'],
      saveHint: [
        '先在 DSH 里正常登录一个账号，再回到这里保存。换账号时：退出登录 → 登录另一个账号 → 再保存一次。',
        'Sign in to an account in DSH first, then save it here. To add another: sign out, sign in with the other account, and save again.'
      ],
      namePlaceholder: ['账号名称，留空自动命名（如 飞狐传说）', 'Account name, blank to auto-name'],
      save: ['保存为账号', 'Save account'],
      listTitle: ['已保存账号', 'Saved accounts'],
      empty: ['还没有保存的账号。', 'No saved accounts yet.'],
      active: ['当前', 'Active'],
      use: ['切换', 'Switch'],
      rename: ['重命名', 'Rename'],
      remove: ['删除', 'Delete'],
      confirmRemove: [
        '删除账号「{name}」？快照与它独立的会话/工作区数据都会被清除。',
        'Delete "{name}"? Its snapshot and its own sessions/workspaces will be discarded.'
      ],
      renameSave: ['保存', 'Save'],
      renameCancel: ['取消', 'Cancel'],
      saved: ['已保存：{name}', 'Saved: {name}'],
      updated: ['已更新：{name}', 'Updated: {name}'],
      switched: ['已切换到：{name}', 'Switched to: {name}'],
      restartingSwitch: [
        '已切换到「{name}」，正在重启以载入该账号的工作区与会话…',
        'Switched to "{name}" — restarting to load that account\'s workspaces and sessions…'
      ],
      restartingShort: [
        '正在重启，载入该账号的界面…',
        'Restarting with that account…'
      ],
      interfaceNote: [
        '每个账号拥有独立的工作区、会话列表与对话内容：切号时插件会关闭并重新打开 DSH，把本机界面数据换成该账号的那份。设置、插件、模型配置与附件仍然共用。',
        'Each account keeps its own workspaces, session list and conversations: switching closes and reopens DSH so the local interface data becomes that account\'s own. Settings, plugins, model configuration and attachments stay shared.'
      ],
      interfaceStale: [
        '上次切号的重启没有走完，界面仍是旧账号的。再点一次该账号的「切换」即可。',
        'The last switch did not finish restarting, so the interface still belongs to the previous account. Click "Switch" on that account again.'
      ],
      removed: ['已删除', 'Deleted'],
      signedOutDone: ['已退出登录', 'Signed out'],
      notSignedIn: ['当前没有登录，先登录再保存', 'Not signed in — sign in first'],
      loadFailed: ['读取失败：{message}', 'Could not load: {message}'],
      actionFailed: ['操作失败：{message}', 'Action failed: {message}'],
      refresh: ['刷新', 'Refresh'],
      privacyNote: [
        '账号快照仅保存在本机（AES-256-GCM 加密，密钥存于 DSH 凭据存储），不会上传任何服务器。',
        'Snapshots stay on this machine (AES-256-GCM; the key lives in the DSH credential store). Nothing is uploaded.'
      ],
      menuTitle: ['账号', 'Accounts'],
      switchAccount: ['切换账号', 'Switch account'],
      moreAccounts: ['更多账号…', 'More accounts…'],
      manage: ['管理账号', 'Manage accounts'],
      back: ['返回账号列表', 'Back to accounts'],
      saveCurrent: ['保存当前登录', 'Save this sign-in'],
      switcherEmpty: ['还没有保存的账号，先在「更多账号」里保存一个', 'No saved accounts yet — save one under "More accounts"'],
      menuEmpty: ['还没有保存的账号', 'No saved accounts yet'],
      signedOutMenu: ['未登录，先在设置里登录账号', 'Not signed in — sign in first'],
      menuHint: ['点账号即切换，立即生效', 'Click an account to switch — takes effect immediately'],
      snapshotUnreadable: [
        '快照无法解密（密钥不匹配或文件已损坏）。先备份 ~/.dsh/account-switcher/accounts.json，删除该文件后重启 DSH 即可重新开始。',
        'Snapshot cannot be decrypted (key mismatch or corrupted file). Back up ~/.dsh/account-switcher/accounts.json, delete it and restart DSH to start over.'
      ],
      pendingWriteFailed: [
        '切号标记写入失败（磁盘可能已满或不可写），本次切换已取消，凭据未改动。',
        'Could not write the switch marker (disk may be full or read-only); the switch was cancelled and credentials unchanged.'
      ]
    };

    const DICT_ZH = {};
    const DICT_EN = {};
    for (const key of Object.keys(MESSAGES)) {
      DICT_ZH[key] = MESSAGES[key][0];
      DICT_EN[key] = MESSAGES[key][1];
    }

    function translateWith(dict) {
      return function t(key, params) {
        const template = typeof dict[key] === 'string' ? dict[key] : key;
        if (params === undefined || params === null) return template;
        return template.replace(/\{(\w+)\}/g, function (match, name) {
          return params[name] !== undefined ? String(params[name]) : match;
        });
      };
    }

    /** Fallback translation when the composition has no locale service. */
    const tBrowser = translateWith(
      typeof navigator !== 'undefined' && /^zh/i.test(navigator.language || '') ? DICT_ZH : DICT_EN
    );

    async function callHost(action, body) {
      const response = await fetch(ROUTE_PREFIX + action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body === undefined ? {} : body),
        credentials: 'same-origin'
      });
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (payload === null) throw new Error('HTTP ' + response.status);
      return payload;
    }

    const CSS = [
      '.das-root { display: flex; flex-direction: column; gap: 14px; padding: 4px 2px 24px; }',
      '.das-card { border: 1px solid rgba(127,127,127,.22); border-radius: 14px; padding: 16px 18px; background: rgba(127,127,127,.05); }',
      '.das-card-title { font-size: 13px; font-weight: 600; margin-bottom: 10px; opacity: .92; }',
      '.das-status { display: flex; align-items: center; gap: 10px; font-size: 13px; }',
      '.das-dot { width: 8px; height: 8px; border-radius: 50%; background: #37b26a; flex: none; }',
      '.das-dot.off { background: rgba(127,127,127,.55); }',
      '.das-spacer { flex: 1; }',
      '.das-row { display: flex; align-items: center; gap: 8px; margin-top: 10px; }',
      '.das-input { flex: 1; min-width: 0; padding: 8px 11px; border-radius: 9px; border: 1px solid rgba(127,127,127,.28); background: rgba(0,0,0,.16); color: inherit; font: inherit; outline: none; }',
      '.das-input:focus { border-color: rgba(63,124,255,.7); }',
      '.das-btn { padding: 7px 13px; border-radius: 9px; border: 1px solid rgba(127,127,127,.28); background: rgba(127,127,127,.1); color: inherit; font: inherit; cursor: pointer; white-space: nowrap; }',
      '.das-btn:hover { background: rgba(127,127,127,.2); }',
      '.das-btn.primary { border-color: transparent; background: #3f7cff; color: #fff; font-weight: 600; }',
      '.das-btn.primary:hover { background: #5089ff; }',
      '.das-btn.danger { color: #ff6b6b; border-color: rgba(255,107,107,.35); }',
      '.das-btn.danger:hover { background: rgba(255,107,107,.14); }',
      '.das-btn[disabled] { opacity: .5; cursor: default; }',
      '.das-list { display: flex; flex-direction: column; gap: 6px; }',
      '.das-item { display: flex; align-items: center; gap: 11px; padding: 9px 10px; border-radius: 10px; }',
      '.das-item:hover { background: rgba(127,127,127,.1); }',
      '.das-item.active { background: rgba(63,124,255,.1); }',
      '.das-avatar { width: 26px; height: 26px; flex: none; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 600; color: #fff; overflow: hidden; }',
      '.das-avatar-img { width: 100%; height: 100%; object-fit: cover; display: block; }',
      '.das-name { flex: 1; min-width: 0; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.das-badge { flex: none; font-size: 11px; padding: 1px 7px; border-radius: 999px; background: rgba(55,178,106,.16); color: #4ec584; }',
      '.das-hint { margin: 10px 0 0; font-size: 12px; line-height: 1.7; opacity: .6; }',
      '.das-note { margin: 12px 0 0; font-size: 11.5px; line-height: 1.7; opacity: .45; }',
      '.das-error { margin: 8px 0 0; font-size: 12px; color: #ff6b6b; }',
      '.das-ok { margin: 8px 0 0; font-size: 12px; color: #4ec584; }',
      '.das-edit { flex: 1; min-width: 0; display: flex; gap: 6px; }',
      /* 侧边栏账号菜单 */
      '.das-launch-wrap { flex: 1; min-width: 0; display: flex; }',
      '.das-launch-wrap.rail { flex: none; }',
      '.das-launch { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 5px 8px; border: 0; border-radius: 10px; background: transparent; color: inherit; font: inherit; font-size: 13px; cursor: pointer; text-align: left; }',
      '.das-launch:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); }',
      '.das-launch-rail { flex: none; width: 36px; height: 36px; padding: 0; justify-content: center; }',
      '.das-launch-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary, inherit); }',
      '.das-launch-caret { flex: none; font-size: 10px; opacity: .5; }',
      '.das-pop { position: fixed; z-index: 2147483000; width: 268px; max-height: 70vh; overflow: auto; padding: 8px; border-radius: 14px; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.24)); background: var(--dsw-alias-bg-base, Canvas); color: var(--dsw-alias-label-primary, inherit); box-shadow: 0 18px 48px rgba(0,0,0,.34); font-size: 13px; }',
      '.das-pop-title { display: flex; align-items: center; gap: 6px; padding: 4px 8px 8px; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary, inherit); opacity: .85; }',
      '.das-pop-empty { padding: 10px 8px; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-tertiary, inherit); opacity: .8; }',
      '.das-pop-sep { height: 1px; margin: 6px 4px; background: var(--dsw-alias-border-l1, rgba(127,127,127,.18)); }',
      '.das-pop-item { display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 8px; border: 0; border-radius: 9px; background: transparent; color: inherit; font: inherit; font-size: 13px; text-align: left; cursor: pointer; }',
      '.das-pop-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.14)); }',
      '.das-pop-item.active { background: rgba(63,124,255,.12); }',
      '.das-pop-item:disabled { opacity: .55; cursor: default; }',
      '.das-pop-item.danger { color: var(--dsw-alias-state-error-primary, #ff6b6b); }',
      '.das-pop-item.row { cursor: default; }',
      '.das-pop-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.das-pop-check { flex: none; font-size: 12px; color: var(--dsw-alias-brand-primary, #4ec584); }',
      '.das-pop-icon { flex: none; width: 26px; text-align: center; opacity: .7; }',
      '.das-pop-back { padding: 0 4px; border: 0; background: transparent; color: inherit; font: inherit; font-size: 15px; line-height: 1; cursor: pointer; opacity: .7; }',
      '.das-pop-back:hover { opacity: 1; }',
      '.das-pop-save { display: flex; gap: 6px; padding: 0 4px 8px; }',
      '.das-pop-save .das-input { padding: 6px 9px; font-size: 12.5px; }',
      '.das-pop-hint { padding: 6px 8px 2px; font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-tertiary, inherit); opacity: .7; }',
      '.das-pop-error { padding: 6px 8px 2px; font-size: 12px; color: var(--dsw-alias-state-error-primary, #ff6b6b); }',
      '.das-pop-ok { padding: 6px 8px 2px; font-size: 12px; color: var(--dsw-alias-state-business-primary, #4ec584); }',
      '.das-pop .das-btn { padding: 5px 10px; font-size: 12.5px; }',
      '.das-pop .das-edit { gap: 5px; }',
      /* 注入官方账号菜单的账号段 */
      '.das-inmenu { display: flex; flex-direction: column; gap: 1px; padding: 2px 0 4px; }',
      '.das-inmenu-title { padding: 4px 10px 2px; font-size: 11.5px; line-height: 1.4; color: var(--dsw-alias-label-tertiary, inherit); opacity: .75; }',
      '.das-inmenu-item { display: flex; align-items: center; gap: 9px; width: 100%; padding: 6px 10px; border: 0; border-radius: 8px; background: transparent; color: inherit; font: inherit; font-size: 13px; text-align: left; cursor: pointer; }',
      '.das-inmenu-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.16)); }',
      '.das-inmenu-item:disabled { opacity: .55; cursor: default; }',
      '.das-inmenu-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.das-inmenu-check { flex: none; font-size: 12px; color: var(--dsw-alias-brand-primary, #4ec584); }',
      '.das-inmenu-hint { padding: 4px 10px 2px; font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-tertiary, inherit); opacity: .7; }',
      '.das-inmenu-sep { height: 1px; margin: 4px 8px 2px; background: var(--dsw-alias-border-l1, rgba(127,127,127,.2)); }',
      '.das-inmenu .das-avatar { width: 22px; height: 22px; font-size: 11px; }',
      '.das-inmenu-icon { width: 22px; flex: none; text-align: center; opacity: .8; }',
      '.das-inmenu-chevron { flex: none; font-size: 13px; opacity: .55; }',
      '.das-inmenu-item.row { cursor: default; padding-right: 4px; }',
      '.das-inmenu-action { flex: none; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: inherit; font: inherit; font-size: 12px; line-height: 1; cursor: pointer; opacity: .6; }',
      '.das-inmenu-action:hover { opacity: 1; background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.2)); }',
      '.das-inmenu-back { margin-right: 2px; padding: 0 4px; border: 0; background: transparent; color: inherit; font: inherit; font-size: 15px; line-height: 1; cursor: pointer; opacity: .7; }',
      '.das-inmenu-back:hover { opacity: 1; }',
      '.das-inmenu-input { flex: 1; min-width: 0; padding: 3px 7px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.3)); background: rgba(0,0,0,.18); color: inherit; font: inherit; font-size: 12.5px; outline: none; }'
    ].join('\n');

    function initial(name) {
      const text = String(name || '').trim();
      return text === '' ? '?' : text.slice(0, 1).toUpperCase();
    }

    /**
     * The official account UI service, when this composition mounts it. It is
     * only read for facts the user can already see (display name, picture) so a
     * new snapshot starts out named and drawn like the account it belongs to.
     */
    let readAccountUi = () => null;

    /** Re-read the official account profile; set once the composition exposes it. */
    let refreshOfficial = () => {};

    /** What the official account row shows right now; fallback when no account UI service. */
    function renderedProfile() {
      if (typeof document === 'undefined') return { name: '', avatarUrl: '' };
      const trigger = document.querySelector('button[data-signed-out][aria-haspopup="menu"]');
      if (trigger === null) return { name: '', avatarUrl: '' };
      const image = trigger.querySelector('img[src]');
      return {
        name: (trigger.textContent || '').replace(/\s+/g, ' ').trim(),
        avatarUrl: image === null ? '' : image.getAttribute('src') || ''
      };
    }

    /**
     * Live profile as the official UI shows it right now, without placeholder
     * filtering. For display only — what lands on screen never lands on disk.
     */
    function liveProfile() {
      let snapshot = null;
      try {
        snapshot = readAccountUi();
      } catch {
        snapshot = null;
      }
      let name = '';
      let avatarUrl = '';
      if (snapshot !== null && typeof snapshot === 'object') {
        const profile = snapshot.details && snapshot.details.profile;
        const value = profile && profile.status === 'ready' ? profile.value : null;
        if (value && typeof value.name === 'string') name = value.name;
        if (value && typeof value.avatarUrl === 'string') avatarUrl = value.avatarUrl;
        const avatar = snapshot.avatar;
        if (avatarUrl === '' && avatar && avatar.status === 'ready' && typeof avatar.url === 'string') {
          avatarUrl = avatar.url;
        }
      }
      if (name === '' || avatarUrl === '') {
        const rendered = renderedProfile();
        if (name === '') name = rendered.name;
        if (avatarUrl === '') avatarUrl = rendered.avatarUrl;
      }
      return { name: name.trim().slice(0, 40), avatarUrl };
    }

    /**
     * Profile of the signed-in account as the official UI shows it right now.
     * No placeholder filtering: a mid-load glitch only flashes on screen and is
     * self-healed the next time the account is online, while filtering here
     * would permanently block legitimate nicknames that merely look like one.
     */
    function currentProfile() {
      return liveProfile();
    }

    /**
     * Auto-save a sign-in the snapshots don't know yet: signed in, but no row
     * claims the current credentials. Covers the common case automatically;
     * the manual save button stays as the fallback.
     * Returns the refreshed state after saving, or null when nothing was done.
     */
    async function ensureSaved(state) {
      if (state === null || state.signedIn !== true) return null;
      if ((state.accounts || []).some((entry) => entry.active === true)) return null;
      const profile = liveProfile();
      try {
        const payload = await callHost('save', {
          name: profile.name,
          officialName: profile.name,
          avatarUrl: profile.avatarUrl
        });
        return payload !== null && payload.ok === true ? payload.state : null;
      } catch {
        /* 自动保存失败不阻塞渲染；用户仍可手动保存 */
        return null;
      }
    }

    /** Save body: the typed name, falling back to the official display name. */
    function saveBody(name) {
      const profile = currentProfile();
      const typed = typeof name === 'string' ? name.trim() : '';
      /* officialName 单独上送：身份键只认官方资料名，用户手输名字只作显示用途。 */
      return { name: typed !== '' ? typed : profile.name, officialName: profile.name, avatarUrl: profile.avatarUrl };
    }

    /** Avatar URL for a row: the snapshot's own picture, or the live profile for the active account. */
    function avatarUrlFor(account) {
      if (typeof account.avatarUrl === 'string' && account.avatarUrl !== '') return account.avatarUrl;
      if (account.active === true) return currentProfile().avatarUrl;
      return '';
    }

    /** Menu display name: the signed-in account follows the live official nickname, snapshots keep their own. */
    function displayNameFor(account) {
      if (account && account.active === true) {
        const live = liveProfile().name;
        if (live !== '') return live;
      }
      return account.name;
    }

    function Avatar(props) {
      const url = typeof props.avatarUrl === 'string' ? props.avatarUrl : '';
      const [broken, setBroken] = React.useState(false);
      return h(
        'span',
        {
          className: 'das-avatar',
          style: { background: props.color || '#4a4c52' }
        },
        url !== '' && !broken
          ? h('img', {
              className: 'das-avatar-img',
              src: url,
              alt: '',
              referrerPolicy: 'no-referrer',
              onError: () => setBroken(true)
            })
          : initial(props.name)
      );
    }

    function App(props) {
      const t = props.t || tBrowser;
      const [state, setState] = React.useState(null);
      const [draft, setDraft] = React.useState('');
      const [busy, setBusy] = React.useState('');
      const [message, setMessage] = React.useState(null);
      const [error, setError] = React.useState(null);
      const [editing, setEditing] = React.useState(null);
      const [editValue, setEditValue] = React.useState('');

      const applyState = React.useCallback((next) => {
        if (next && next.ok === true && next.state) setState(next.state);
      }, []);

      const refresh = React.useCallback(async () => {
        try {
          let payload = await callHost('state');
          if (payload !== null && payload.ok === true) {
            const saved = await ensureSaved(payload.state);
            if (saved !== null) payload = { ...payload, state: saved };
          }
          applyState(payload);
          if (payload.ok !== true) {
            setError(
              payload.error === 'snapshot-unreadable'
                ? t('snapshotUnreadable')
                : t('loadFailed', { message: payload.error || '' })
            );
          }
        } catch (cause) {
          setError(t('loadFailed', { message: String((cause && cause.message) || cause) }));
        }
      }, [applyState, t]);

      React.useEffect(() => {
        refresh();
      }, [refresh]);

      const run = React.useCallback(
        async (action, body, doneText) => {
          setBusy(action);
          setError(null);
          setMessage(null);
          try {
            const payload = await callHost(action, body);
            if (payload.ok !== true) {
              if (payload.error === 'not-signed-in') setError(t('notSignedIn'));
              else if (payload.error === 'snapshot-unreadable') setError(t('snapshotUnreadable'));
              else if (payload.error === 'cannot-write-pending') setError(t('pendingWriteFailed'));
              else setError(t('actionFailed', { message: payload.error || '' }));
              return;
            }
            applyState(payload);
            if (payload.restarting === true) {
              const target = payload.target || {};
              setMessage(t('restartingSwitch', { name: target.name || '' }));
              return;
            }
            setMessage(doneText);
          } catch (cause) {
            setError(t('actionFailed', { message: String((cause && cause.message) || cause) }));
          } finally {
            setBusy('');
          }
        },
        [applyState, t]
      );

      const accounts = (state && state.accounts) || [];
      const signedIn = Boolean(state && state.signedIn);

      return h(
        'div',
        { className: 'das-root' },
        h(
          'div',
          { className: 'das-card' },
          h('div', { className: 'das-card-title' }, t('currentTitle')),
          h(
            'div',
            { className: 'das-status' },
            h('span', { className: 'das-dot' + (signedIn ? '' : ' off') }),
            h('span', null, signedIn ? t('signedIn') : t('signedOut')),
            h('span', { className: 'das-spacer' }),
            signedIn
              ? h(
                  'button',
                  {
                    className: 'das-btn',
                    disabled: busy !== '',
                    onClick: () => run('signOut', {}, t('signedOutDone'))
                  },
                  t('signOut')
                )
              : null
          ),
          h(
            'div',
            { className: 'das-row' },
            h('input', {
              className: 'das-input',
              placeholder: t('namePlaceholder'),
              value: draft,
              onChange: (event) => setDraft(event.target.value)
            }),
            h(
              'button',
              {
                className: 'das-btn primary',
                disabled: busy !== '' || !signedIn,
                onClick: () =>
                  run('save', saveBody(draft), t('saved', { name: draft.trim() || t('saveTitle') })).then(() =>
                    setDraft('')
                  )
              },
              t('save')
            ),
            h(
              'button',
              { className: 'das-btn', disabled: busy !== '', onClick: () => refresh() },
              t('refresh')
            )
          ),
          h('p', { className: 'das-hint' }, t('saveHint'))
        ),
        h(
          'div',
          { className: 'das-card' },
          h('div', { className: 'das-card-title' }, t('listTitle') + ' · ' + accounts.length),
          accounts.length === 0
            ? h('p', { className: 'das-hint' }, t('empty'))
            : h(
                'div',
                { className: 'das-list' },
                accounts.map((account) =>
                  h(
                    'div',
                    { className: 'das-item' + (account.active ? ' active' : ''), key: account.id },
                    h(Avatar, { name: account.name, color: account.color, avatarUrl: avatarUrlFor(account) }),
                    editing === account.id
                      ? h(
                          'span',
                          { className: 'das-edit' },
                          h('input', {
                            className: 'das-input',
                            value: editValue,
                            autoFocus: true,
                            onChange: (event) => setEditValue(event.target.value),
                            onKeyDown: (event) => {
                              if (event.key === 'Enter') {
                                const name = editValue;
                                setEditing(null);
                                run('rename', { id: account.id, name }, t('updated', { name }));
                              }
                              if (event.key === 'Escape') setEditing(null);
                            }
                          }),
                          h(
                            'button',
                            {
                              className: 'das-btn',
                              onClick: () => {
                                const name = editValue;
                                setEditing(null);
                                run('rename', { id: account.id, name }, t('updated', { name }));
                              }
                            },
                            t('renameSave')
                          ),
                          h('button', { className: 'das-btn', onClick: () => setEditing(null) }, t('renameCancel'))
                        )
                      : h('span', { className: 'das-name' }, displayNameFor(account)),
                    account.active ? h('span', { className: 'das-badge' }, t('active')) : null,
                    editing === account.id
                      ? null
                      : h(
                          'button',
                          {
                            className: 'das-btn',
                            disabled: busy !== '' || account.active,
                            onClick: () => run('switch', { id: account.id }, t('switched', { name: account.name }))
                          },
                          t('use')
                        ),
                    editing === account.id
                      ? null
                      : h(
                          'button',
                          {
                            className: 'das-btn',
                            disabled: busy !== '',
                            onClick: () => {
                              setEditing(account.id);
                              setEditValue(account.name);
                            }
                          },
                          t('rename')
                        ),
                    editing === account.id
                      ? null
                      : h(
                          'button',
                          {
                            className: 'das-btn danger',
                            disabled: busy !== '',
                            onClick: () => {
                              if (typeof window !== 'undefined' && window.confirm && !window.confirm(t('confirmRemove', { name: account.name }))) return;
                              run('remove', { id: account.id }, t('removed'));
                            }
                          },
                          t('remove')
                        )
                  )
                )
              ),
          h('p', { className: 'das-note' }, t('interfaceNote')),
          h('p', { className: 'das-note' }, t('privacyNote'))
        ),
        state !== null && state.interfacePending === true
          ? h('p', { className: 'das-error' }, t('interfaceStale'))
          : null,
        error !== null ? h('p', { className: 'das-error' }, error) : null,
        message !== null ? h('p', { className: 'das-ok' }, message) : null
      );
    }

    /* ---------- 侧边栏账号菜单 ---------- */

    /** Account state plus the three host calls both surfaces need. */
    function useAccountStore(t) {
      const [state, setState] = React.useState(null);
      const [busy, setBusy] = React.useState('');
      const [error, setError] = React.useState(null);

      const apply = React.useCallback((payload) => {
        if (payload && payload.ok === true && payload.state) {
          setState(payload.state);
          setError(null);
          return true;
        }
        return false;
      }, []);

      const refresh = React.useCallback(async () => {
        try {
          let payload = await callHost('state');
          if (payload && payload.ok === true) {
            const saved = await ensureSaved(payload.state);
            if (saved !== null) payload = { ...payload, state: saved };
          }
          if (!apply(payload)) {
            const code = payload && payload.error;
            setError(
              code === 'snapshot-unreadable'
                ? t('snapshotUnreadable')
                : t('loadFailed', { message: code || '' })
            );
          }
        } catch (cause) {
          setError(t('loadFailed', { message: String((cause && cause.message) || cause) }));
        }
      }, [apply, t]);

      /** @returns the host payload on success, `null` when the action failed. */
      const run = React.useCallback(
        async (action, body) => {
          setBusy(action);
          setError(null);
          try {
            const payload = await callHost(action, body);
            if (!apply(payload)) {
              const code = payload && payload.error;
              setError(
                code === 'not-signed-in'
                  ? t('notSignedIn')
                  : code === 'snapshot-unreadable'
                    ? t('snapshotUnreadable')
                    : code === 'cannot-write-pending'
                      ? t('pendingWriteFailed')
                      : t('actionFailed', { message: code || '' })
              );
              return null;
            }
            return payload;
          } catch (cause) {
            setError(t('actionFailed', { message: String((cause && cause.message) || cause) }));
            return null;
          } finally {
            setBusy('');
          }
        },
        [apply, t]
      );

      return { state, busy, error, refresh, run };
    }

    /**
     * Whether the account rows are currently living inside the official account
     * menu. Once the injection works, our own sidebar row steps aside.
     */
    const inMenu = {
      active: false,
      listeners: new Set(),
      setActive(value) {
        if (this.active === value) return;
        this.active = value;
        for (const listener of this.listeners) listener(value);
      },
      subscribe(listener) {
        this.listeners.add(listener);
        return () => {
          this.listeners.delete(listener);
        };
      }
    };

    /**
     * The official account menu (`settings.launcher`, a single slot whose rows
     * are hard-coded in `@deepseek-ai/dsh-client-ui-settings-account`) exposes
     * no extension point, so its account rows can only be appended through the
     * DOM. The menu opens on a click on its trigger — `button[data-signed-out]`
     * with `aria-haspopup="menu"` — and the popup is portaled to `<body>` with
     * `data-menu-material`. If either marker disappears in a future build, the
     * injection never attaches and the plugin's own row stays visible.
     */
    function createMenuInjection() {
      const TRIGGER = 'button[data-signed-out][aria-haspopup="menu"]';
      let readTranslate = () => tBrowser;
      let started = false;
      let expecting = false;
      let expectTimer = 0;
      let current = null;
      let observer = null;
      let poll = 0;
      let polls = 0;
      /** Set once a menu was filled: a later miss must not resurrect the own row. */
      let attachedOnce = false;

      /** Ask the official menu to close itself, as Escape would. */
      function closeMenu() {
        try {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        } catch {
          /* 关闭失败不影响已经完成的动作 */
        }
      }

      function avatarFor(account) {
        const avatar = document.createElement('span');
        avatar.className = 'das-avatar';
        avatar.style.background = account.color || '#4a4c52';
        const url = avatarUrlFor(account);
        if (url === '') {
          avatar.textContent = initial(account.name);
        } else {
          const image = document.createElement('img');
          image.className = 'das-avatar-img';
          image.alt = '';
          image.referrerPolicy = 'no-referrer';
          image.src = url;
          image.addEventListener('error', () => {
            avatar.textContent = initial(account.name);
          });
          avatar.append(image);
        }
        return avatar;
      }

      function glyph(text, className) {
        const span = document.createElement('span');
        span.className = className;
        span.textContent = text;
        return span;
      }

      function item(leading, label, active) {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('role', 'menuitem');
        button.className = 'das-inmenu-item';
        if (leading !== null) button.append(leading);
        const name = document.createElement('span');
        name.className = 'das-inmenu-name';
        name.textContent = label;
        button.append(name);
        if (active === true) button.append(glyph('✓', 'das-inmenu-check'));
        return button;
      }

      function note(text) {
        const node = document.createElement('div');
        node.className = 'das-inmenu-hint';
        node.textContent = text;
        return node;
      }

      function separator() {
        const line = document.createElement('div');
        line.className = 'das-inmenu-sep';
        return line;
      }

      /** Management rows: rename in place, delete with a confirm. */
      function manageRows(block, accounts, active, t) {
        if (accounts.length === 0) block.append(note(t('menuEmpty')));
        for (const account of accounts) {
          const row = document.createElement('div');
          row.className = 'das-inmenu-item row';
          row.append(avatarFor(account));
          const name = document.createElement('span');
          name.className = 'das-inmenu-name';
          name.textContent = displayNameFor(account);
          row.append(name);
          if (active !== null && active.id === account.id) row.append(glyph('✓', 'das-inmenu-check'));

          const rename = document.createElement('button');
          rename.type = 'button';
          rename.className = 'das-inmenu-action';
          rename.setAttribute('aria-label', t('rename'));
          rename.title = t('rename');
          rename.textContent = '✎';
          rename.addEventListener('click', () => {
            const input = document.createElement('input');
            input.className = 'das-inmenu-input';
            input.value = account.name;
            name.replaceWith(input);
            input.focus();
            input.select();
            const commit = () => {
              if (input.disabled) return;
              input.disabled = true;
              void callHost('rename', { id: account.id, name: input.value }).then(
                () => {
                  void fill(block);
                },
                () => {
                  input.disabled = false;
                }
              );
            };
            input.addEventListener('keydown', (event) => {
              if (event.key === 'Enter') commit();
            });
            input.addEventListener('blur', commit);
          });
          row.append(rename);

          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'das-inmenu-action';
          remove.setAttribute('aria-label', t('remove'));
          remove.title = t('remove');
          remove.textContent = '×';
          remove.addEventListener('click', () => {
            if (typeof window !== 'undefined' && window.confirm
              && !window.confirm(t('confirmRemove', { name: account.name }))) return;
            void callHost('remove', { id: account.id }).then(
              () => {
                void fill(block);
              },
              () => undefined
            );
          });
          row.append(remove);
          block.append(row);
        }
      }

      async function readState() {
        try {
          const payload = await callHost('state');
          return payload !== null && payload.ok === true ? payload.state : null;
        } catch {
          return null;
        }
      }

      /**
       * Snapshots saved before the display name / picture was known carry the
       * auto name and a blank avatar. The active account is the one whose facts
       * are on screen right now, so patch it in place instead of asking again.
       */
      async function enrichActive(state) {
        if (state === null || state.signedIn !== true) return state;
        const active = (state.accounts || []).find((entry) => entry.active) || null;
        if (active === null) return state;
        const profile = currentProfile();
        /* 名字以官方昵称为准：自动命名的补全，改名过的也对齐；头像只在快照还没有时补。 */
        const nameDirty = profile.name !== '' && profile.name !== active.name;
        const avatarDirty = active.avatarUrl === '' && profile.avatarUrl !== '';
        if (!nameDirty && !avatarDirty) return state;
        try {
          const patched = await callHost('enrich', {
            id: active.id,
            name: nameDirty ? profile.name : '',
            avatarUrl: avatarDirty ? profile.avatarUrl : ''
          });
          if (patched !== null && patched.ok === true && patched.unchanged !== true) return readState();
        } catch {
          /* 补全失败就用现有名字与头像继续渲染 */
        }
        return state;
      }

      async function fill(block) {
        const t = readTranslate();
        let state = await readState();
        const saved = await ensureSaved(state);
        if (saved !== null) state = saved;
        state = await enrichActive(state);
        if (current === null || current.block !== block || block.parentNode === null) return;

        const accounts = (state && state.accounts) || [];
        const signedIn = Boolean(state && state.signedIn);
        const active = accounts.find((entry) => entry.active) || null;

        block.textContent = '';

        if (current.mode === 'manage') {
          const head = document.createElement('div');
          head.className = 'das-inmenu-title';
          const back = document.createElement('button');
          back.type = 'button';
          back.className = 'das-inmenu-back';
          back.setAttribute('aria-label', t('back'));
          back.textContent = '‹';
          back.addEventListener('click', () => {
            if (current === null) return;
            current.mode = 'list';
            void fill(block);
          });
          head.append(back, document.createTextNode(t('manage')));
          block.append(head);
          manageRows(block, accounts, active, t);
          block.append(separator());
          return;
        }

        block.append(glyph(t('menuTitle'), 'das-inmenu-title'));

        if (accounts.length === 0) block.append(note(signedIn ? t('menuEmpty') : t('signedOutMenu')));

        for (const account of accounts) {
          const button = item(avatarFor(account), displayNameFor(account), active !== null && active.id === account.id);
          button.addEventListener('click', () => {
            button.disabled = true;
            void callHost('switch', { id: account.id }).then(
              (payload) => {
                /* 需要换界面数据时应用会自己重启：留在菜单里说明一句，别让它像闪退。 */
                if (payload !== null && payload !== undefined && payload.restarting === true) {
                  button.replaceChildren(glyph('⏳', 'das-inmenu-icon'), document.createTextNode(t('restartingShort')));
                  return;
                }
                closeMenu();
                refreshOfficial();
              },
              () => {
                button.disabled = false;
              }
            );
          });
          block.append(button);
        }

        if (signedIn && active === null) {
          const save = item(glyph('＋', 'das-inmenu-icon'), t('saveCurrent'), false);
          save.addEventListener('click', () => {
            save.disabled = true;
            void callHost('save', saveBody('')).then(
              () => closeMenu(),
              () => {
                save.disabled = false;
              }
            );
          });
          block.append(save);
        }

        const more = item(glyph('⇄', 'das-inmenu-icon'), t('moreAccounts'), false);
        more.append(glyph('›', 'das-inmenu-chevron'));
        more.addEventListener('click', () => {
          if (current === null) return;
          current.mode = 'manage';
          void fill(block);
        });
        block.append(more);
        block.append(separator());
      }

      function detach() {
        if (current === null) return;
        current.guard.disconnect();
        if (current.block.parentNode !== null) current.block.parentNode.removeChild(current.block);
        current = null;
      }

      function attach(menu) {
        detach();
        const viewport = menu.querySelector('div[role="presentation"]') || menu;
        const block = document.createElement('div');
        block.className = 'das-inmenu';
        viewport.insertBefore(block, viewport.firstChild);
        // 官方列表重渲染时可能挤掉外部节点，掉了就放回去
        const guard = new MutationObserver(() => {
          if (block.parentNode === null && menu.isConnected && current !== null && current.block === block) {
            viewport.insertBefore(block, viewport.firstChild);
          }
        });
        guard.observe(viewport, { childList: true });
        current = { menu, block, guard, mode: 'list' };
        attachedOnce = true;
        inMenu.setActive(true);
        if (poll !== 0) {
          clearInterval(poll);
          poll = 0;
        }
        void fill(block);
      }

      /** Hide our own row as soon as the official launcher exists; it owns the menu we fill. */
      function watchTrigger() {
        if (typeof document === 'undefined') return;
        polls += 1;
        if (document.querySelector(TRIGGER) !== null) {
          inMenu.setActive(true);
          if (poll !== 0) {
            clearInterval(poll);
            poll = 0;
          }
        } else if (polls > 40 && poll !== 0) {
          clearInterval(poll);
          poll = 0;
        }
      }

      function onTriggerClick(event) {
        const node = event.target instanceof Element ? event.target.closest(TRIGGER) : null;
        if (node === null) return;
        // 只关心"即将打开"的点击，收起菜单的那次不参与判定
        if (node.getAttribute('aria-expanded') === 'true') return;
        expecting = true;
        if (expectTimer !== 0) clearTimeout(expectTimer);
        expectTimer = setTimeout(() => {
          expecting = false;
          expectTimer = 0;
          // 官方菜单结构变了：退回自己的入口，别把用户的两条路都堵死
          if (!attachedOnce) {
            inMenu.setActive(false);
            if (poll !== 0) {
              clearInterval(poll);
              poll = 0;
            }
          }
        }, 1000);
      }

      function onMutations(records) {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node.nodeType !== 1 || typeof node.matches !== 'function') continue;
            if (!node.matches('[data-menu-material][role="menu"]')) continue;
            if (!expecting) continue;
            expecting = false;
            attach(node);
            return;
          }
          if (current !== null && !current.menu.isConnected) detach();
        }
      }

      return {
        /** Install the hook once; `translate` is read lazily so locale switches apply. */
        start(getTranslate) {
          readTranslate = getTranslate;
          if (started) return;
          started = true;
          document.addEventListener('click', onTriggerClick, true);
          observer = new MutationObserver(onMutations);
          observer.observe(document.body, { childList: true });
          watchTrigger();
          poll = setInterval(watchTrigger, 1500);
        },
        /** Re-check now, after a commit that may have just rendered the official launcher row. */
        watch: watchTrigger,
        dispose() {
          if (started) document.removeEventListener('click', onTriggerClick, true);
          if (observer !== null) observer.disconnect();
          observer = null;
          if (expectTimer !== 0) clearTimeout(expectTimer);
          expectTimer = 0;
          if (poll !== 0) clearInterval(poll);
          poll = 0;
          started = false;
          detach();
        }
      };
    }

    /** Account launcher in the sidebar foot: current account, quick switch, sign out. */
    function SidebarMenu(props) {
      const t = props.t || tBrowser;
      const wide = props.wide !== false;
      const { state, busy, error, refresh, run } = useAccountStore(t);
      const accounts = (state && state.accounts) || [];
      const signedIn = Boolean(state && state.signedIn);
      const active = accounts.find((item) => item.active) || null;

      const [open, setOpen] = React.useState(false);
      const [view, setView] = React.useState('list');
      const [anchor, setAnchor] = React.useState(null);
      const [draft, setDraft] = React.useState('');
      const [editing, setEditing] = React.useState(null);
      const [editValue, setEditValue] = React.useState('');
      const [message, setMessage] = React.useState(null);
      const trigger = React.useRef(null);
      const popover = React.useRef(null);

      React.useEffect(() => {
        void refresh();
      }, [refresh]);

      // 与官方账号行同一批渲染，等这次提交落地后再确认它是否就位
      React.useEffect(() => {
        const timer = setTimeout(() => {
          if (typeof props.onReady === 'function') props.onReady();
        }, 0);
        return () => clearTimeout(timer);
      }, []);

      // 登录或退出也可能发生在官方账号页，回到窗口时重读一次
      React.useEffect(() => {
        const onFocus = () => {
          void refresh();
        };
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
      }, [refresh]);

      const close = React.useCallback(() => {
        setOpen(false);
        setView('list');
        setEditing(null);
      }, []);

      const toggle = React.useCallback(() => {
        if (open) {
          close();
          return;
        }
        const element = trigger.current;
        const box = element !== null && typeof element.getBoundingClientRect === 'function'
          ? element.getBoundingClientRect()
          : null;
        setAnchor(box === null ? null : { left: box.left, top: box.top });
        setMessage(null);
        setOpen(true);
        void refresh();
      }, [open, close, refresh]);

      React.useEffect(() => {
        if (!open) return undefined;
        const onPointerDown = (event) => {
          const target = event.target;
          if (popover.current !== null && popover.current.contains(target)) return;
          if (trigger.current !== null && trigger.current.contains(target)) return;
          close();
        };
        const onKeyDown = (event) => {
          if (event.key === 'Escape') close();
        };
        document.addEventListener('mousedown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown);
        return () => {
          document.removeEventListener('mousedown', onPointerDown, true);
          document.removeEventListener('keydown', onKeyDown);
        };
      }, [open, close]);

      const switchTo = React.useCallback(
        async (account) => {
          const payload = await run('switch', { id: account.id });
          if (payload === null) return;
          if (payload.restarting === true) {
            setMessage(t('restartingShort'));
            return;
          }
          refreshOfficial();
          close();
        },
        [run, close, t]
      );

      const saveCurrent = React.useCallback(async () => {
        const payload = await run('save', saveBody(draft));
        if (payload === null) return;
        const saved = payload.account && payload.account.name ? payload.account.name : draft.trim();
        setDraft('');
        setMessage(t('saved', { name: saved }));
      }, [run, draft, t]);

      const renameTo = React.useCallback(
        async (account, name) => {
          setEditing(null);
          const payload = await run('rename', { id: account.id, name });
          if (payload !== null) setMessage(t('updated', { name }));
        },
        [run, t]
      );

      const removeAccount = React.useCallback(
        async (account) => {
          if (typeof window !== 'undefined' && window.confirm && !window.confirm(t('confirmRemove', { name: account.name }))) return;
          const payload = await run('remove', { id: account.id });
          if (payload !== null) setMessage(t('removed'));
        },
        [run, t]
      );

      const signOutNow = React.useCallback(async () => {
        const payload = await run('signOut', {});
        if (payload !== null) setMessage(t('signedOutDone'));
      }, [run, t]);

      const [merged, setMerged] = React.useState(inMenu.active);
      React.useEffect(() => inMenu.subscribe(setMerged), []);

      // 账号已并入官方菜单后，这一行让位，避免出现两个入口
      if (merged) return null;

      const disabled = busy !== '';
      const rows = [];

      if (view === 'list') {
        rows.push(h('div', { className: 'das-pop-title', key: 'title' }, t('menuTitle')));
        if (accounts.length === 0) {
          rows.push(
            h('div', { className: 'das-pop-empty', key: 'empty' }, signedIn ? t('switcherEmpty') : t('signedOutMenu'))
          );
        }
        for (const account of accounts) {
          rows.push(
            h(
              'button',
              {
                type: 'button',
                key: account.id,
                className: 'das-pop-item' + (account.active ? ' active' : ''),
                disabled,
                onClick: () => {
                  void switchTo(account);
                }
              },
              h(Avatar, { name: account.name, color: account.color, avatarUrl: avatarUrlFor(account) }),
              h('span', { className: 'das-pop-name' }, account.name),
              account.active ? h('span', { className: 'das-pop-check' }, '✓') : null
            )
          );
        }
        if (signedIn && active === null) {
          rows.push(
            h(
              'button',
              {
                type: 'button',
                key: 'save-now',
                className: 'das-pop-item',
                disabled,
                onClick: () => {
                  void saveCurrent();
                }
              },
              h('span', { className: 'das-pop-icon' }, '＋'),
              h('span', { className: 'das-pop-name' }, t('saveCurrent'))
            )
          );
        }
        rows.push(h('div', { className: 'das-pop-sep', key: 'sep' }));
        rows.push(
          h(
            'button',
            {
              type: 'button',
              key: 'more',
              className: 'das-pop-item',
              onClick: () => {
                setMessage(null);
                setView('manage');
              }
            },
            h('span', { className: 'das-pop-icon' }, '⋯'),
            h('span', { className: 'das-pop-name' }, t('moreAccounts'))
          )
        );
        if (signedIn) {
          rows.push(
            h(
              'button',
              {
                type: 'button',
                key: 'signout',
                className: 'das-pop-item danger',
                disabled,
                onClick: () => {
                  void signOutNow();
                }
              },
              h('span', { className: 'das-pop-icon' }, '⏻'),
              h('span', { className: 'das-pop-name' }, t('signOut'))
            )
          );
        }
        if (accounts.length > 0) rows.push(h('div', { className: 'das-pop-hint', key: 'hint' }, t('menuHint')));
      } else {
        rows.push(
          h(
            'div',
            { className: 'das-pop-title', key: 'title' },
            h(
              'button',
              {
                type: 'button',
                className: 'das-pop-back',
                'aria-label': t('back'),
                onClick: () => {
                  setView('list');
                  setEditing(null);
                  setMessage(null);
                }
              },
              '‹'
            ),
            t('manage')
          )
        );
        if (signedIn) {
          rows.push(
            h(
              'div',
              { className: 'das-pop-save', key: 'save' },
              h('input', {
                className: 'das-input',
                placeholder: t('namePlaceholder'),
                value: draft,
                onChange: (event) => setDraft(event.target.value),
                onKeyDown: (event) => {
                  if (event.key === 'Enter') void saveCurrent();
                }
              }),
              h(
                'button',
                { type: 'button', className: 'das-btn primary', disabled, onClick: () => { void saveCurrent(); } },
                t('save')
              )
            )
          );
        }
        if (accounts.length === 0) rows.push(h('div', { className: 'das-pop-empty', key: 'empty' }, t('empty')));
        for (const account of accounts) {
          rows.push(
            h(
              'div',
              { className: 'das-pop-item row', key: account.id },
              h(Avatar, { name: account.name, color: account.color, avatarUrl: avatarUrlFor(account) }),
              editing === account.id
                ? h(
                    'span',
                    { className: 'das-edit' },
                    h('input', {
                      className: 'das-input',
                      value: editValue,
                      autoFocus: true,
                      onChange: (event) => setEditValue(event.target.value),
                      onKeyDown: (event) => {
                        if (event.key === 'Enter') void renameTo(account, editValue);
                        if (event.key === 'Escape') setEditing(null);
                      }
                    }),
                    h(
                      'button',
                      { type: 'button', className: 'das-btn', onClick: () => { void renameTo(account, editValue); } },
                      t('renameSave')
                    )
                  )
                : h('span', { className: 'das-pop-name' }, account.name),
              account.active ? h('span', { className: 'das-pop-check' }, '✓') : null,
              editing === account.id
                ? null
                : h(
                    'button',
                    {
                      type: 'button',
                      className: 'das-pop-back',
                      title: t('rename'),
                      'aria-label': t('rename'),
                      onClick: () => {
                        setEditing(account.id);
                        setEditValue(account.name);
                      }
                    },
                    '✎'
                  ),
              editing === account.id
                ? null
                : h(
                    'button',
                    {
                      type: 'button',
                      className: 'das-pop-back',
                      title: t('remove'),
                      'aria-label': t('remove'),
                      onClick: () => { void removeAccount(account); }
                    },
                    '×'
                  )
            )
          );
        }
        rows.push(h('div', { className: 'das-pop-hint', key: 'note' }, t('privacyNote')));
      }

      const status = error !== null
        ? h('div', { className: 'das-pop-error', key: 'error' }, error)
        : message !== null
          ? h('div', { className: 'das-pop-ok', key: 'ok' }, message)
          : null;

      const launcher = h(
        'button',
        {
          ref: trigger,
          type: 'button',
          className: 'das-launch' + (wide ? '' : ' das-launch-rail'),
          'aria-haspopup': 'menu',
          'aria-expanded': open,
          'aria-label': active !== null ? active.name : t('switchAccount'),
          title: active !== null ? active.name : t('switchAccount'),
          onClick: toggle
        },
        h(Avatar, {
          name: active !== null ? active.name : signedIn ? '?' : '＋',
          color: active !== null ? active.color : undefined
        }),
        wide ? h('span', { className: 'das-launch-name' }, active !== null ? active.name : t('switchAccount')) : null,
        wide ? h('span', { className: 'das-launch-caret' }, '⌄') : null
      );

      let panel = null;
      if (open) {
        const width = 268;
        const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : width;
        const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 0;
        const style = anchor === null
          ? { left: '8px', bottom: '8px', visibility: 'hidden' }
          : {
              left: Math.round(Math.max(8, Math.min(anchor.left, viewportWidth - width - 8))) + 'px',
              bottom: Math.round(Math.max(8, viewportHeight - anchor.top + 8)) + 'px'
            };
        panel = h('div', { className: 'das-pop', ref: popover, style, role: 'menu' }, rows, status);
      }

      return h(
        'div',
        { className: 'das-launch-wrap' + (wide ? '' : ' rail') },
        launcher,
        panel === null ? null : ReactDOM !== null ? ReactDOM.createPortal(panel, document.body) : panel
      );
    }

    function apply(ctx) {
      ctx.effect(() => {
        const styleEl = document.createElement('style');
        styleEl.textContent = CSS;
        document.head.appendChild(styleEl);
        return () => {
          if (styleEl.parentNode !== null) styleEl.parentNode.removeChild(styleEl);
        };
      }, 'dsh-desktop-account-switcher: styles');

      const locale = ctx.get('locale');
      let translate = tBrowser;
      if (locale !== undefined && typeof locale.register === 'function' && typeof locale.bind === 'function') {
        ctx.effect(() => locale.register(NS, { zh: DICT_ZH, en: DICT_EN }), 'dsh-desktop-account-switcher: dictionaries');
        translate = locale.bind(NS);
      }

      const slots = ctx.get('slots');
      if (slots === undefined) return;

      // 官方账号 UI 只在部分组合里挂载；有它才能把头像和显示名一起存进快照
      if (typeof ctx.emit === 'function') {
        refreshOfficial = () => {
          try {
            void ctx.emit('account-ui/refresh');
          } catch {
            /* 官方没挂这个事件时静默跳过 */
          }
        };
      }
      const accountUi = ctx.get('accountUi');
      if (accountUi !== undefined && typeof accountUi.getSnapshot === 'function') {
        readAccountUi = () => accountUi.getSnapshot();
      }

      let registered = null;
      let launcherRegistered = null;
      const injection = createMenuInjection();
      const mount = () => {
        if (registered !== null) {
          registered();
          registered = null;
        }
        if (launcherRegistered !== null) {
          launcherRegistered();
          launcherRegistered = null;
        }
        injection.start(() => translate);
        registered = slots.inject('settings.section', () =>
          slots.register(
            {
              name: 'settings.section',
              id: 'dsh-desktop-account-switcher',
              order: 31,
              label: () => translate('nav')
            },
            (props) => h(App, Object.assign({}, props, { t: translate }))
          )
        );
        // 侧边栏底部（Settings 上方）的账号入口；slot 不存在时 inject 不会回调。
        // 账号行成功并入官方菜单后，这一行会自己隐藏（见 inMenu）。
        launcherRegistered = slots.inject('sidebar.footer.action', () =>
          slots.register(
            {
              name: 'sidebar.footer.action',
              id: 'dsh-desktop-account-switcher',
              order: 10
            },
            (props) => h(SidebarMenu, Object.assign({}, props, { t: translate, onReady: injection.watch }))
          )
        );
      };

      ctx.effect(() => {
        mount();
        return () => {
          if (registered !== null) {
            registered();
            registered = null;
          }
          if (launcherRegistered !== null) {
            launcherRegistered();
            launcherRegistered = null;
          }
          injection.dispose();
        };
      }, 'dsh-desktop-account-switcher: settings section and sidebar entry');

      if (typeof ctx.on === 'function') ctx.on('locale/change', mount);
    }

    module.exports = {
      apply,
      /* A client plugin only sees services its `inject` names. */
      inject: ['slots', 'locale'],
      /* Exposed for the i18n key-parity check. */
      __messages: MESSAGES
    };
    //#endregion
    return module.exports;
  }
});
