function formatLogMessage(data) {
    let parsed;
    try {
        parsed = JSON.parse(data);
    } catch {
        return String(data);
    }
    return parsed !== null && typeof parsed === 'object' ? JSON.stringify(parsed, null, 2) : String(parsed);
}

function quoteJava(value) {
    return '"' + value.replace(/[\x00-\x1f"\\]/g, function (character) {
        let quoted = JSON.stringify(character);
        return quoted.startsWith('"\\u') ? '\\' + character.charCodeAt(0).toString(8).padStart(3, '0') : quoted.slice(1, -1);
    }) + '"';
}

function quoteShell(value) {
    return "'" + value.replace(/'/g, "'\\''") + "'";
}

function renderSnippet(template, language, sessionId, ingestUrl) {
    let quote = JSON.stringify;
    let values = { sessionId, ingestUrl };

    switch (language) {
        case 'pills-php':
            quote = value => '"' + value.replace(/[\x00-\x1f"\\$]/g, character =>
                character < ' ' ? '\\x' + character.charCodeAt(0).toString(16).padStart(2, '0') : '\\' + character
            ) + '"';
            break;
        case 'pills-ruby':
            quote = value => JSON.stringify(value).replace(/#(?=[{@$])/g, '\\#');
            break;
        case 'pills-java':
            quote = quoteJava;
            values.javaBodyPrefix = JSON.stringify({ s: sessionId }).slice(0, -1) + ',"m":"';
            break;
        case 'pills-csharp':
            quote = value => JSON.stringify(value).replace(/[\u0085\u2028\u2029]/g, character =>
                '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0')
            );
            break;
        case 'pills-other':
            quote = quoteShell;
            values.shellBody = JSON.stringify({ s: sessionId, m: 'Your message goes here' });
            break;
    }

    return template.replace(/{%%(\w+)%%}/g, (marker, key) => Object.prototype.hasOwnProperty.call(values, key) ? quote(values[key]) : marker);
}

function StdoutOnline() {
    let parent = this;
    let sessionId = '';
    let itemCounter = 0;
    let skippedItemCounter = 0;
    let maxLogItems = 1000;
    let pinnedPrefix = 'pinned-';
    let frozen = false;
    let localStorageKey = 'stdoutSessionId';
    let themeStorageKey = 'stdoutTheme';
    let stdoutOnlineRegisterSessionPrefix = 'StdoutOnline-Register-Session';
    let reconnectTimer = null;
    let reconnectAttempts = 0;
    let activeSocket = null;

    this.getConfig = function () {
        let config = window.STDOUT_ONLINE_CONFIG || {};
        let wsUrl = (typeof config.wsUrl === 'string' && config.wsUrl.length > 0) ? config.wsUrl : 'ws://localhost:10661';
        let ingestUrl = (typeof config.ingestUrl === 'string' && config.ingestUrl.length > 0) ? config.ingestUrl : 'http://localhost:10661/log';

        return {
            wsUrl: wsUrl.replace(/\/+$/, ''),
            ingestUrl: ingestUrl.replace(/\/+$/, '')
        };
    };

    this.createRandomSessionId = function () {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID().replace(/-/g, '').substring(0, 12);
        }

        if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
            let bytes = new Uint8Array(9);
            window.crypto.getRandomValues(bytes);

            return Array.from(bytes, function (byte) {
                return byte.toString(36).padStart(2, '0').substring(0, 2);
            }).join('').substring(0, 12);
        }

        return Math.random().toString(36).substring(2, 14);
    };

    this.connect = function () {
        sessionId = sessionId.trim();
        if (sessionId.length === 0) {
            alert('No session id defined. Please refresh the page and try again');
            return;
        }

        if (activeSocket && (activeSocket.readyState === WebSocket.OPEN || activeSocket.readyState === WebSocket.CONNECTING)) {
            return;
        }

        if (reconnectTimer !== null) {
            clearTimeout(reconnectTimer);
            reconnectTimer = null;
        }

        let wss = new WebSocket(parent.getConfig().wsUrl);
        activeSocket = wss;
        parent.setConnectionPending(true);
        parent.attachWebSocketHandlers(wss);
    };

    this.setConnectionPending = function (pending) {
        document.querySelector('.connectionSuccess').classList.toggle('hide', pending);
        document.querySelector('.connectionPending').classList.toggle('hide', !pending);
    };

    this.isDarkThemeEnabled = function () {
        return document.body.classList.contains('darkMode');
    };

    this.applyTheme = function (theme) {
        let dark = theme === 'dark';
        document.body.classList.toggle('darkMode', dark);
        document.querySelectorAll('.themeToggleLink').forEach(link => {
            link.textContent = dark ? 'Light mode' : 'Dark mode';
        });
        document.querySelector('meta[name="theme-color"]').content = dark ? '#0b1219' : '#ffffff';
    };

    this.toggleTheme = function () {
        let theme = parent.isDarkThemeEnabled() ? 'light' : 'dark';
        localStorage.setItem(themeStorageKey, theme);
        parent.applyTheme(theme);
    };

    this.setSessionIdInput = function (value, shouldFocusAndSelect) {
        sessionId = String(value || '').trim();
        let input = document.getElementById('sessionId');
        input.value = sessionId;

        if (shouldFocusAndSelect) {
            input.focus();
            input.select();
        }
    };

    this.getReconnectDelay = function () {
        return Math.min(30000, 500 * Math.pow(2, reconnectAttempts));
    };

    this.scheduleReconnect = function () {
        if (reconnectTimer !== null || sessionId.length === 0) {
            return;
        }

        let delay = parent.getReconnectDelay();
        reconnectAttempts++;

        reconnectTimer = window.setTimeout(function () {
            reconnectTimer = null;
            parent.connect();
        }, delay);
    };

    this.truncateLog = function () {
        let logItems = document.querySelectorAll('.logItemContainer.countableItem');
        if (logItems.length > maxLogItems) {
            logItems[logItems.length - 1].remove();
        }
    };

    this.insertLogEntry = function (selector) {
        let template = document.querySelector(selector);
        let entry = template.cloneNode(true);
        entry.classList.remove('toClone', 'hide');
        entry.classList.add('newLogEntry');
        parent.setTimestamp(entry.querySelector('.timestamp'));
        document.querySelector('.logItemContainer.toClone').after(entry);
        return entry;
    };

    this.setTimestamp = function (element, prefix = '') {
        let milliseconds = document.createElement('small');
        milliseconds.textContent = '.' + parent.getCurrentMilliseconds();
        element.replaceChildren(prefix + parent.getDateTimeStr(), milliseconds);
    };

    this.attachWebSocketHandlers = function (wss) {
        wss.onopen = function () {
            if (activeSocket !== wss) {
                wss.close();
                return;
            }
            console.log("Connection established! Registering session " + sessionId);
            wss.send(stdoutOnlineRegisterSessionPrefix + ' ' + sessionId);
            reconnectAttempts = 0;
            parent.setConnectionPending(false);
        };

        wss.onmessage = function (e) {
            if (itemCounter === 0) {
                document.querySelector('.codeSnippetsWrapper').classList.add('hide');
            }
            if (frozen) {
                skippedItemCounter++;
                document.querySelector('.latestFreezeItem .freezeDiscardedMessages').textContent = skippedItemCounter;
                return;
            }

            itemCounter++;
            let entry = parent.insertLogEntry('.logItemContainer.toClone');
            entry.id = 'item-' + itemCounter;
            entry.classList.add('countableItem');
            entry.querySelector('.logItem').textContent = formatLogMessage(e.data);
            entry.querySelector('.logItemCardBody').classList.add('newItemHighlightBg');
            let anchor = document.createElement('a');
            anchor.href = '#' + entry.id;
            anchor.textContent = '#' + itemCounter;
            entry.querySelector('.logItemCounter').append(anchor);
            parent.truncateLog();
        };

        wss.onclose = function (e) {
            if (activeSocket === wss) {
                activeSocket = null;
            }
            parent.setConnectionPending(true);
            console.log('Socket is closed. Retrying connection...', e.reason);
            parent.scheduleReconnect();
        };

        wss.onerror = function () {
            parent.setConnectionPending(true);
            if (wss.readyState === WebSocket.OPEN || wss.readyState === WebSocket.CONNECTING) {
                wss.close();
            }
        };
    };

    this.getDateTimeStr = function () {
        let now = new Date();
        let year = now.getFullYear();
        let month = now.getMonth() + 1;
        let day = now.getDate();
        let hour = now.getHours();
        let min = now.getMinutes();
        let sec = now.getSeconds();

        month = (month.toString().length === 1) ? ('0' + month) : month;
        day = (day.toString().length === 1) ? ('0' + day) : day;
        hour = (hour.toString().length === 1) ? ('0' + hour) : hour;
        min = (min.toString().length === 1) ? ('0' + min) : min;
        sec = (sec.toString().length === 1) ? ('0' + sec) : sec;

        return year + '/' + month + '/' + day + ' ' + hour + ':' + min + ':' + sec;
    };

    this.getCurrentMilliseconds = function () {
        let ms = (new Date()).getMilliseconds();
        ms = (ms.toString().length === 1) ? ('0' + ms) : ms;
        ms = (ms.toString().length === 2) ? ('0' + ms) : ms;

        return ms;
    };

    this.setPinned = function (entry, pinned) {
        let link = entry.querySelector('.logItemPinLink');
        link.classList.toggle('pinned', pinned);
        link.textContent = pinned ? 'Unpin' : 'Pin';
        entry.querySelector('.pinAsterisk').classList.toggle('hide', !pinned);
    };

    this.pinItem = function (entry) {
        parent.setPinned(entry, true);

        let copy = entry.cloneNode(true);
        copy.id = pinnedPrefix + entry.id;
        copy.classList.remove('originalItem', 'newLogEntry');
        copy.classList.add('pinnedItemCopy');
        copy.querySelector('.logItemCardBody').classList.remove('newItemHighlightBg');
        copy.querySelectorAll('.logItemHighlightLink, .logItemRemoveLink').forEach(link => link.remove());
        document.querySelector('.pinnedItems').append(copy);
    };

    this.unpinItem = function (entry) {
        if (entry.classList.contains('pinnedItemCopy')) {
            let original = document.getElementById(entry.id.slice(pinnedPrefix.length));
            if (original) {
                parent.setPinned(original, false);
            }
            entry.remove();
        } else {
            parent.setPinned(entry, false);
            document.getElementById(pinnedPrefix + entry.id)?.remove();
        }
    };

    this.addFreezeMarker = function () {
        parent.insertLogEntry('.freezeItem.toClone').classList.add('latestFreezeItem');
    };

    this.freezeUnfreezeLog = function (link) {
        frozen = !frozen;
        document.body.classList.toggle('frozen', frozen);
        link.textContent = frozen ? 'Unfreeze' : 'Freeze';
        if (frozen) {
            parent.addFreezeMarker();
        } else {
            let marker = document.querySelector('.latestFreezeItem');
            marker.classList.remove('latestFreezeItem');
            marker.querySelector('.freezeText').classList.add('strikeThroughText');
            parent.setTimestamp(marker.querySelector('.unfreezeText'), 'Unfrozen at ');
            marker.querySelector('.freezeItemLinks').classList.remove('hide');
            skippedItemCounter = 0;
        }
    };

    this.clearAll = function () {
        if (!window.confirm('Clear all log items?')) {
            return;
        }

        itemCounter = 0;
        skippedItemCounter = 0;

        document.querySelector('.pinnedItems').replaceChildren();
        document.querySelectorAll('.theLog .removableItem:not(.toClone)').forEach(entry => entry.remove());

        if (frozen) {
            parent.addFreezeMarker();
        }
    };

    this.copyTextToClipboard = async function (text) {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return;
        }

        let textArea = document.createElement('textarea');
        textArea.value = text;
        textArea.setAttribute('readonly', '');
        textArea.style.position = 'fixed';
        textArea.style.top = '-9999px';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.select();

        let copied = document.execCommand('copy');
        document.body.removeChild(textArea);

        if (!copied) {
            throw new Error('Copy failed');
        }
    };

    this.startLogging = function () {
        if (sessionId.length === 0) {
            alert('Session id cannot be empty');
            return;
        }

        let config = parent.getConfig();

        document.querySelector('.welcome').classList.add('hide');
        document.querySelector('.theLog').classList.remove('hide');

        document.querySelectorAll('.codeToCopy').forEach(snippet => {
            snippet.textContent = renderSnippet(snippet.textContent, snippet.closest('.tab-pane').id, sessionId, config.ingestUrl);
        });

        document.querySelector('.sessionIdBadge').textContent = sessionId;
        localStorage.setItem(localStorageKey, sessionId);
        parent.connect();
    };

    this.selectSnippetTab = function (selectedTab) {
        let selectedPane = selectedTab.getAttribute('aria-controls');
        document.querySelectorAll('#pills-tab [role="tab"]').forEach(tab => {
            let selected = tab === selectedTab;
            tab.classList.toggle('active', selected);
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
        });
        document.querySelectorAll('#pills-tabContent .tab-pane').forEach(pane => {
            let selected = pane.id === selectedPane;
            pane.classList.toggle('active', selected);
            pane.classList.toggle('show', selected);
        });
    };

    this.copySnippet = async function (link) {
        let pane = link.closest('.tab-pane');
        let badge = pane.querySelector('.copyCodeSuccess');
        try {
            await parent.copyTextToClipboard(pane.querySelector('.codeToCopy').textContent);
            badge.getAnimations().forEach(animation => animation.cancel());
            badge.hidden = false;
            badge.animate([
                { opacity: 0, offset: 0 },
                { opacity: 1, offset: 50 / 1750 },
                { opacity: 1, offset: 250 / 1750 },
                { opacity: 0, offset: 1 }
            ], 1750).onfinish = () => { badge.hidden = true; };
        } catch (error) {
            console.error('Unable to copy code snippet', error);
            alert('Copy failed. Please copy the snippet manually.');
        }
    };

    this.attachEventListeners = function () {
        const clickHandlers = {
            '.lastSessionIdLink': () => parent.setSessionIdInput(localStorage.getItem(localStorageKey), true),
            '#startLogging': () => {
                sessionId = document.getElementById('sessionId').value.trim();
                parent.startLogging();
            },
            '#pills-tab [role="tab"]': parent.selectSnippetTab,
            '.copyCodeLink': parent.copySnippet,
            '.logItemPinLink': link => {
                let entry = link.closest('.logItemContainer');
                if (link.classList.contains('pinned')) {
                    parent.unpinItem(entry);
                } else {
                    parent.pinItem(entry);
                }
            },
            '.logItemHighlightLink': link => {
                let entry = link.closest('.logItemContainer');
                let highlighted = entry.classList.toggle('highlightItem');
                entry.querySelector('.logItemCardHeader').classList.toggle('highlightItem', highlighted);
            },
            '.logItemCollapseLink': link => {
                let entry = link.closest('.logItemContainer');
                let collapsed = entry.querySelector('.logItemCardBody').classList.toggle('collapsed');
                entry.querySelector('.logItem').classList.toggle('collapsed', collapsed);
                link.textContent = collapsed ? 'Uncollapse' : 'Collapse';
            },
            '.logItemRemoveLink': link => {
                let entry = link.closest('.removableItem');
                entry.animate([{ opacity: 1 }, { opacity: 0 }], 250).onfinish = () => entry.remove();
            },
            '.getCodeLink': () => document.querySelector('.codeSnippetsWrapper').classList.remove('hide'),
            '.codeSnippetsCloseLink': () => document.querySelector('.codeSnippetsWrapper').classList.add('hide'),
            '.freezeLogLink': parent.freezeUnfreezeLog,
            '.clearLogLink': parent.clearAll,
            '.themeToggleLink': parent.toggleTheme
        };

        document.addEventListener('click', event => {
            for (let [selector, handler] of Object.entries(clickHandlers)) {
                let control = event.target.closest(selector);
                if (control) {
                    event.preventDefault();
                    handler(control);
                    break;
                }
            }
        });

        document.getElementById('pills-tab').addEventListener('keydown', event => {
            let tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'));
            let index = tabs.indexOf(event.target);
            if (index === -1) {
                return;
            }

            switch (event.key) {
                case 'ArrowLeft': index = (index + tabs.length - 1) % tabs.length; break;
                case 'ArrowRight': index = (index + 1) % tabs.length; break;
                case 'Home': index = 0; break;
                case 'End': index = tabs.length - 1; break;
                case ' ': break;
                default: return;
            }

            event.preventDefault();
            parent.selectSnippetTab(tabs[index]);
            tabs[index].focus();
        });
    };

    this.displayLastSessionId = function () {
        let lastSessionId = localStorage.getItem(localStorageKey);
        if (lastSessionId) {
            let link = document.querySelector('.lastSessionIdLink');
            link.querySelector('.lastSessionId').textContent = lastSessionId;
            link.classList.remove('hide');
        }
    };

    this.init = function () {
        parent.applyTheme(localStorage.getItem(themeStorageKey) === 'dark' ? 'dark' : 'light');
        parent.displayLastSessionId();
        parent.setSessionIdInput(parent.createRandomSessionId(), false);
        parent.attachEventListeners();
    };
}

let stdoutOnline = new StdoutOnline();
stdoutOnline.init();
