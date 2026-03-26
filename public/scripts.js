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
        parent.connectionStatusPending();
        parent.attachWebSocketHandlers(wss);
    };

    this.connectionStatusSuccess = function () {
        $('.connectionSuccess').removeClass('hide');
        $('.connectionPending').addClass('hide');
    };

    this.connectionStatusPending = function () {
        $('.connectionSuccess').addClass('hide');
        $('.connectionPending').removeClass('hide');
    };

    this.updateThemeColor = function () {
        $('meta[name="theme-color"]').attr('content', parent.isDarkThemeEnabled() ? '#0b1219' : '#ffffff');
    };

    this.updateThemeToggleLabel = function () {
        $('.themeToggleLink').text(parent.isDarkThemeEnabled() ? 'Light mode' : 'Dark mode');
    };

    this.isDarkThemeEnabled = function () {
        return $('body').hasClass('darkMode');
    };

    this.applyTheme = function (theme) {
        $('body').toggleClass('darkMode', theme === 'dark');
        parent.updateThemeToggleLabel();
        parent.updateThemeColor();
    };

    this.toggleTheme = function () {
        let theme = parent.isDarkThemeEnabled() ? 'light' : 'dark';
        localStorage.setItem(themeStorageKey, theme);
        parent.applyTheme(theme);
    };

    this.setSessionIdInput = function (value, shouldFocusAndSelect) {
        let normalizedValue = String(value || '').trim();
        $('#sessionId').val(normalizedValue);
        sessionId = normalizedValue;

        if (shouldFocusAndSelect) {
            $('#sessionId').trigger('focus').trigger('select');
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
        let $logItems = $('div.logItemContainer.countableItem');
        if ($logItems.length > maxLogItems) {

            $logItems.last().remove();
        }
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
            parent.connectionStatusSuccess();
        };

        wss.onmessage = function (e) {
            if (itemCounter === 0) {
                //hide code snippets when first message arrives
                $('.codeSnippetsWrapper').addClass('hide');
            }
            if (frozen) {
                skippedItemCounter++;
                $('.latestFreezeItem .freezeDiscardedMessages').text(skippedItemCounter);
                return;
            }
            itemCounter++;
            let $logItemToClone = $('div.logItemContainer.toClone');
            $logItemToClone
                .clone()
                .removeClass('toClone hide')
                .addClass('countableItem')
                .insertAfter($logItemToClone)
                .attr('id', 'item-' + itemCounter)

                .find('.logItem')
                .text(JSON.parse(e.data))
                .end()

                .find('.timestamp')
                .html(parent.getDateTimeStr() + '<small>.' + parent.getCurrentMilliseconds() + '</small>')
                .end()

                .find('.logItemCounter')
                .html('<a href="#item-' + itemCounter + '">#' + itemCounter + '</a>')
                .end()

                .find('.logItemCardBody')
                .addClass('newItemHighlightBg')
                .end()

                .hide()
                .fadeIn(100)
            ;

            parent.truncateLog();
        };

        wss.onclose = function (e) {
            if (activeSocket === wss) {
                activeSocket = null;
            }
            parent.connectionStatusPending();
            console.log('Socket is closed. Retrying connection...', e.reason);
            parent.scheduleReconnect();
        };

        wss.onerror = function () {
            parent.connectionStatusPending();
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

    this.pinItem = function ($pinLink) {
        let $container = $pinLink.closest('.logItemContainer');
        parent.togglePinnedItemContainer($container);
        parent.clonePinnedItemContainer($container);
    };

    this.unpinItem = function ($pinLink) {
        $pinLink.removeClass('.pinned');
        let $container = $pinLink.closest('.logItemContainer');
        if ($container.hasClass('pinnedItemCopy')) {
            let id = $container.attr('id').substring(pinnedPrefix.length);
            $container.remove();
            parent.togglePinnedItemContainer($('#' + id));
        } else {
            parent.togglePinnedItemContainer($container);
            $('#' + pinnedPrefix + $container.attr('id')).remove();
        }
    };

    this.togglePinnedItemContainer = function ($container) {
        let $pinLink = $container.find('.logItemPinLink');
        $pinLink.toggleClass('pinned');
        $pinLink.text($pinLink.text() === 'Pin' ? 'Unpin' : 'Pin');
        $container
            .find('.pinAsterisk')
            .toggleClass('hide')
        ;
    };

    this.clonePinnedItemContainer = function ($container) {
        $container
            .clone()
            .removeClass('originalItem')
            .attr('id', pinnedPrefix + $container.attr('id'))
            .addClass('pinnedItemCopy')
            .find('.logItemCardBody ')
            .removeClass('newItemHighlightBg')
            .end()
            .find('.logItemHighlightLink, .logItemRemoveLink')
            .remove()
            .end()
            .appendTo('.pinnedItems')
        ;
    };

    this.addFreezeMarker = function () {
        $('div.freezeItem.toClone')
            .clone()
            .removeClass('toClone hide')
            .addClass('latestFreezeItem')
            .insertAfter($('div.logItemContainer.toClone'))
            .find('.timestamp')
            .html(parent.getDateTimeStr() + '<small>.' + parent.getCurrentMilliseconds() + '</small>')
            .end()
            .hide()
            .fadeIn(100)
        ;
    };

    this.freezeUnfreezeLog = function ($freezeLink) {
        $('body').toggleClass('frozen');
        $freezeLink.text($freezeLink.text() === 'Freeze' ? 'Unfreeze' : 'Freeze');
        frozen = !frozen;
        if (frozen) {
            parent.addFreezeMarker();
        } else {
            $('.latestFreezeItem')
                .removeClass('latestFreezeItem')
                .find('.logItem .freezeText')
                .addClass('strikeThroughText')
                .end()
                .find('.logItem .unfreezeText')
                .html('Unfrozen at ' + parent.getDateTimeStr() + '<small>.' + parent.getCurrentMilliseconds() + '</small>')
                .end()
                .find('.freezeItemLinks')
                .removeClass('hide')
            ;
            skippedItemCounter = 0;
        }
    };

    this.clearAll = function () {
        if (!window.confirm('Clear all log items?')) {
            return;
        }

        itemCounter = 0;
        skippedItemCounter = 0;

        $('.pinnedItems').empty();
        $('.theLog .removableItem').not('.toClone').remove();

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
        sessionId = sessionId.trim();
        if (sessionId.length === 0) {
            alert('Session id cannot be empty');
            return;
        }

        let config = parent.getConfig();

        $('div.welcome').addClass('hide');
        $('div.theLog').removeClass('hide');

        $('.codeToCopy').each(function (i, codeSnippet) {
            let $codeSnippet = $(codeSnippet);
            let text = $codeSnippet.text()
                .replace(/{%%sessionId%%}/g, sessionId)
                .replace(/{%%ingestUrl%%}/g, config.ingestUrl);
            $codeSnippet.text(text);
        });

        $('.sessionIdBadge').text(sessionId);

        localStorage.setItem(localStorageKey, sessionId);

        parent.connect();
    };

    this.attachEventListeners = function () {
        //Copy last session id from local storage into the session input
        $(document).on('click', '.lastSessionIdLink', function (e) {
            parent.setSessionIdInput(localStorage.getItem(localStorageKey), true);
            e.preventDefault();
        });

        //Hide homepage content and start logging
        $(document).on('click', '#startLogging', function (e) {
            sessionId = String($('#sessionId').val() || '').trim();
            parent.startLogging();
            e.preventDefault();
        });

        //Copy code snippet into clipboard
        $(document).on('click', '.copyCodeLink', async function (e) {
            e.preventDefault();

            let $copyLink = $(this);
            let $tabPane = $copyLink.closest('.tab-pane');
            let $successBadge = $copyLink.siblings('span.copyCodeSuccess');

            try {
                await parent.copyTextToClipboard($copyLink.siblings('pre.codeToCopy').text());
                $tabPane.find('span.copyCodeSuccess').hide();
                $successBadge.stop(true, true).fadeIn(50).delay(200).fadeOut(1500);
            } catch (error) {
                console.error('Unable to copy code snippet', error);
                alert('Copy failed. Please copy the snippet manually.');
            }
        });

        //Pin log item
        $(document).on('click', '.logItemPinLink:not(.pinned)', function (e) {
            parent.pinItem($(this));
            e.preventDefault();
        });

        //Unpin pinned log item
        $(document).on('click', '.logItemPinLink.pinned', function (e) {
            parent.unpinItem($(this));
            e.preventDefault();
        });

        //Highlight log item
        $(document).on('click', '.logItemHighlightLink', function (e) {
            $(this)
                .closest('.logItemContainer')
                .toggleClass('highlightItem')
                .find('.logItemCardHeader')
                .toggleClass('highlightItem');
            e.preventDefault();
        });

        //Collapse log item
        $(document).on('click', '.logItemCollapseLink', function (e) {
            let $this = $(this);
            $this.text($this.text() === 'Collapse' ? 'Uncollapse' : 'Collapse');
            $this
                .closest('.logItemContainer')
                .find('.logItem, .card-body')
                .toggleClass('collapsed')
            ;
            e.preventDefault();
        });

        //Remove log item
        $(document).on('click', '.logItemRemoveLink', function (e) {
            $(this).closest('.removableItem').fadeOut(250, function () {
                $(this).remove();
            });
            e.preventDefault();
        });

        //Show code snippets
        $(document).on('click', '.getCodeLink', function (e) {
            $('.codeSnippetsWrapper').removeClass('hide');
            e.preventDefault();
        });

        //Hide code snippets
        $(document).on('click', '.codeSnippetsCloseLink', function (e) {
            $('.codeSnippetsWrapper').addClass('hide');
            e.preventDefault();
        });

        //Freeze/unfreeze log
        $(document).on('click', '.freezeLogLink', function (e) {
            parent.freezeUnfreezeLog($(this));
            e.preventDefault();
        });

        //Clear all log items
        $(document).on('click', '.clearLogLink', function (e) {
            parent.clearAll();
            e.preventDefault();
        });

        //Toggle dark mode
        $(document).on('click', '.themeToggleLink', function (e) {
            e.preventDefault();
            parent.toggleTheme();
        });
    };

    this.displayLastSessionId = function () {
        //If there's a session id stored in local storage, display link to use last session id below session input
        if (localStorage.getItem(localStorageKey) !== null && localStorage.getItem(localStorageKey).length > 0) {
            $('.lastSessionIdLink')
                .removeClass('hide')
                .find('.lastSessionId')
                .text(localStorage.getItem(localStorageKey))
            ;
        }
    };

    this.generateSessionId = function () {
        parent.setSessionIdInput(parent.createRandomSessionId(), false);
    };

    this.javascriptLoaded = function() {
        $('.hideOnJs').addClass('hide');
    };

    this.init = function () {
        parent.applyTheme(localStorage.getItem(themeStorageKey) === 'dark' ? 'dark' : 'light');
        parent.javascriptLoaded();
        parent.displayLastSessionId();
        parent.generateSessionId();
        parent.attachEventListeners();
    };
}

let stdoutOnline = new StdoutOnline();
$(stdoutOnline.init);
