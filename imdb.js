(function () {
    'use strict';

    if (window.imdb_safe_loader_v15) return;
    window.imdb_safe_loader_v15 = true;

    var style = document.createElement('style');
    style.textContent = `
        .card__vote, .card__rating { display: none !important; }
        .rate--tmdb, .rate--lampa, .rate--kp, .rate--imdb { display: none !important; }
        .imdb-poster-badge {
            position: absolute; right: 0.4em; bottom: 0.4em;
            background: rgba(0,0,0,0.85); color: #f5c518;
            font-weight: 700; font-size: 0.85em;
            padding: 0.15em 0.45em; border-radius: 0.3em;
            z-index: 10; pointer-events: none; line-height: 1.2;
        }
        .imdb-custom-inside {
            display: inline-flex; align-items: center;
            background: rgba(245, 197, 24, 0.15); border: 1px solid rgba(245, 197, 24, 0.4);
            color: #f5c518; padding: 4px 10px; border-radius: 6px;
            font-weight: bold; font-size: 0.95em; margin-right: 10px; vertical-align: middle;
        }
        .imdb-custom-inside svg { width: 16px; height: 16px; margin-right: 5px; fill: #f5c518; }
    `;
    document.head.appendChild(style);

    var queue = [];
    var busy = false;
    var inProgress = {};

    function showBadge(view, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0' || !view || !view.length) return;
        var existing = view.find('.imdb-poster-badge');
        if (existing.length) {
            if (existing.text() !== 'IMDb ' + rating) existing.text('IMDb ' + rating);
            return;
        }
        view.append('<div class="imdb-poster-badge">IMDb ' + rating + '</div>');
    }

    function parseJson(res) {
        if (typeof res === 'string') { try { return JSON.parse(res); } catch (e) { return null; } }
        return res;
    }

    function detectType(d) {
        if (d.name || d.original_name || d.first_air_date || d.number_of_seasons) return 'tv';
        return 'movie';
    }

    function buildTmdbUrl(path, extraParams) {
        var base = Lampa.TMDB.api(path);
        var sep = base.indexOf('?') !== -1 ? '&' : '?';
        if (base.indexOf('api_key=') === -1) { base += sep + 'api_key=' + Lampa.TMDB.key(); sep = '&'; }
        if (extraParams) base += sep + extraParams;
        return base;
    }

    function applyAndSave(id, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0') return;
        var val = parseFloat(String(rating).replace(',', '.'));
        if (isNaN(val) || val <= 0) return;
        var formatted = val.toFixed(1);

        var c = Lampa.Storage.cache('imdb_poster_cache_v15', 1000, {});
        c[String(id)] = formatted;
        Lampa.Storage.set('imdb_poster_cache_v15', c);

        $('.card').each(function () {
            var cardEl = $(this);
            var inst = cardEl.data('card') || this.card;
            var d = (inst && inst.data) || cardEl.data('item') || this.card_data;
            if (d && d.id == id) showBadge(cardEl.find('.card__view'), formatted);
        });

        var openRender = $('.full-start').last();
        if (openRender.length) injectInside(openRender, formatted);
    }

    function readKnownRating(id) {
        var c2 = Lampa.Storage.cache('imdb_poster_cache_v15', 1000, {});
        if (c2[String(id)]) return c2[String(id)];
        return null;
    }

    function getJson(url, ok, err) {
        var net = new Lampa.Reguest();
        net.silent(url, function (raw) {
            var data = parseJson(raw);
            if (data) ok(data); else if (err) err();
        }, function () { if (err) err(); });
    }

    // ===== ДОНОР: WIKIDATA (ПОИСК ПО ОРИГИНАЛЬНОМУ НАЗВАНИЮ) =====
    function getImdbIdFromWikidata(data, type, callback) {
        // Собираем возможные названия: сначала оригинальные, потом локализованные
        var titles = [];
        
        if (type === 'tv') {
            if (data.original_name) titles.push(data.original_name);
            if (data.name && data.name !== data.original_name) titles.push(data.name);
        } else {
            if (data.original_title) titles.push(data.original_title);
            if (data.title && data.title !== data.original_title) titles.push(data.title);
        }

        // Убираем дубликаты и пустые строки
        titles = titles.filter(function(item, pos) {
            return item && titles.indexOf(item) === pos;
        });

        if (!titles.length) return callback(null);

        var year = parseInt((data.release_date || data.first_air_date || '').substring(0, 4));
        
        // Рекурсивная функция перебора названий
        function tryTitle(index) {
            if (index >= titles.length) return callback(null);
            
            var title = titles[index];
            var escapedTitle = title.replace(/"/g, '\\"');
            
            var sparql = `
                SELECT ?imdb WHERE {
                  ?film wdt:P31/wdt:P279* wd:Q11424 .
                  ?film rdfs:label "${escapedTitle}"@en .
                  OPTIONAL { ?film wdt:P577 ?date . }
                  ?film wdt:P345 ?imdb .
                  ${year ? `FILTER(YEAR(?date) = ${year})` : ''}
                } LIMIT 1
            `;
            
            var url = 'https://query.wikidata.org/sparql?query=' + encodeURIComponent(sparql) + '&format=json';
            
            getJson(url, function(res) {
                if (res && res.results && res.results.bindings && res.results.bindings.length) {
                    callback(res.results.bindings[0].imdb.value);
                } else {
                    // Если не нашли на английском, пробуем следующий вариант (например, локализованный)
                    tryTitle(index + 1);
                }
            }, function() {
                // При ошибке сети пробуем следующее название
                tryTitle(index + 1);
            });
        }

        tryTitle(0);
    }

    function nextTask() {
        if (busy || !queue.length) return;
        busy = true;
        var task = queue.shift();
        processTask(task, function () {
            setTimeout(function () { busy = false; nextTask(); }, 200);
        });
    }

    function processTask(task, done) {
        var data = task.data;
        var view = task.view;
        var cacheKey = String(data.id);
        
        var key = Lampa.Storage.get('imdb_omdb_key', ''); 

        var known = readKnownRating(cacheKey);
        if (known) { showBadge(view, known); delete inProgress[cacheKey]; return done(); }
        if (!key) { delete inProgress[cacheKey]; return done(); }

        var type = task.type || detectType(data);

        function finish() { delete inProgress[cacheKey]; done(); }

        function queryOmdb(imdbId) {
            var q = '?' + 'apikey=' + encodeURIComponent(key) + '&i=' + encodeURIComponent(imdbId);
            getJson('https://www.omdbapi.com/' + q, function (res) {
                if (res && res.imdbRating && res.imdbRating !== 'N/A') {
                    applyAndSave(cacheKey, res.imdbRating);
                }
                finish();
            }, finish);
        }

        // 1. Прямой ID из данных
        var directId = data.imdb_id || (data.external_ids && data.external_ids.imdb_id);
        if (directId) return queryOmdb(directId);

        // 2. Запрос к TMDB
        var u1 = buildTmdbUrl(type + '/' + data.id + '/external_ids');
        getJson(u1, function (res) {
            var im = res && res.imdb_id;
            if (im) return queryOmdb(im);

            // 3. Если TMDB не дал ID, идём в Wikidata
            getImdbIdFromWikidata(data, type, function(imdbId) {
                if (imdbId) queryOmdb(imdbId);
                else finish();
            });
        }, function() {
            // Если TMDB вообще недоступен, сразу идём в Wikidata
            getImdbIdFromWikidata(data, type, function(imdbId) {
                if (imdbId) queryOmdb(imdbId);
                else finish();
            });
        });
    }

    function enqueue(data, view, cardEl) {
        if (!data || !data.id) return;
        var cacheKey = String(data.id);
        var known = readKnownRating(cacheKey);

        if (known) { showBadge(view, known); return; }
        if (inProgress[cacheKey]) return;
        inProgress[cacheKey] = true;
        queue.push({ data: data, view: view, type: detectType(data) });
        nextTask();
    }

    function loadListenerExtensions(callback) {
        if (window.lampa_listener_extensions) { callback(); return; }
        var script = document.createElement('script');
        script.src = 'https://levende.github.io/lampa-plugins/listener-extensions.js';
        script.onload = function () {
            var tries = 0;
            var timer = setInterval(function () {
                tries++;
                if (window.lampa_listener_extensions || tries > 30) {
                    clearInterval(timer);
                    callback();
                }
            }, 100);
        };
        script.onerror = function () { setTimeout(callback, 1000); };
        document.head.appendChild(script);
    }

    function subscribeToEvents() {
        Lampa.Listener.follow('card', function (e) {
            if (e.type !== 'build' || !e.object) return;
            var card = e.object;
            if (!card.data || !card.data.id) return;
            var view = card.render().find('.card__view');
            if (view.length) enqueue(card.data, view, card.render());
        });

        Lampa.Listener.follow('line', function (e) {
            if (!e.body) return;
            setTimeout(function() {
                $(e.body).find('.card').each(function() {
                    var cardEl = $(this);
                    var inst = cardEl.data('card') || this.card;
                    if (inst && inst.data && inst.data.id) {
                        var v = cardEl.find('.card__view');
                        if (v.length) enqueue(inst.data, v, cardEl);
                    }
                });
            }, 100);
        });
    }

    function injectInside(render, rating) {
        if (!rating) return;
        var target = render.find('.full-start__pg, .full-start__status, .full-start__tags').first();
        if (!target.length) target = render.find('.full-start__title').first();
        if (!target.length) return;
        if (render.find('.imdb-custom-inside').length) {
            render.find('.imdb-custom-inside .value').text(rating);
            return;
        }
        var html = `<div class="imdb-custom-inside">
            <svg viewBox="0 0 24 24"><path d="M14.16 8.65v6.7h-1.7v-6.7h1.7zM5.94 8.65h-1.8v6.7h3.2v-1.65H5.94v-5.05zm10.49 0h-1.44v6.7h1.44v-6.7zm-5.2 0h-1.35l-1.12 3.82-1.1-3.82H6.3l1.56 5.06v1.64h1.7V13.7l1.67-5.05zM18.28 8.65h-1.74v6.7h1.74c1.12 0 1.8-.7 1.8-1.72v-3.26c0-1.02-.68-1.72-1.8-1.72zm.1 4.98h-.14v-3.33h.14c.2 0 .3.13.3.38v2.57c0 .25-.1.38-.3.38z"/></svg>
            IMDb <span class="value" style="margin-left: 4px;">${rating}</span>
        </div>`;
        target.before(html);
    }

    Lampa.Listener.follow('full', function (e) {
        if ((e.type === 'complite' || e.type === 'complete') && e.data && e.data.movie) {
            var mov = e.data.movie;
            var render = e.object && e.object.activity && e.object.activity.render();
            if (!render) return;
            var known = readKnownRating(mov.id);
            if (known) {
                injectInside(render, known);
            } else {
                enqueue(mov, $(), null);
                var attempts = 0;
                var timer = setInterval(function() {
                    attempts++;
                    var r = readKnownRating(mov.id);
                    if (r) { clearInterval(timer); injectInside(render, r); }
                    else if (attempts > 30) { clearInterval(timer); }
                }, 500);
            }
        }
    });

    setInterval(function () {
        $('.card').each(function () {
            var cardEl = $(this);
            var view = cardEl.find('.card__view');
            var inst = cardEl.data('card') || this.card;
            var data = (inst && inst.data) || this.card_data || cardEl.data('item');
            
            if (!data || !data.id) return;
            var known = readKnownRating(data.id);
            if (known) {
                showBadge(view, known);
            } else if (!view.find('.imdb-poster-badge').length) {
                enqueue(data, view, cardEl);
            }
        });
    }, 800);

    function addSettings() {
        if (!Lampa.SettingsApi) return;
        Lampa.SettingsApi.addComponent({
            component: 'imdb_omdb_settings',
            name: 'IMDb Рейтинги',
            icon: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M14.16 8.65v6.7h-1.7v-6.7h1.7zM5.94 8.65h-1.8v6.7h3.2v-1.65H5.94v-5.05zm10.49 0h-1.44v6.7h1.44v-6.7zm-5.2 0h-1.35l-1.12 3.82-1.1-3.82H6.3l1.56 5.06v1.64h1.7V13.7l1.67-5.05zM18.28 8.65h-1.74v6.7h1.74c1.12 0 1.8-.7 1.8-1.72v-3.26c0-1.02-.68-1.72-1.8-1.72zm.1 4.98h-.14v-3.33h.14c.2 0 .3.13.3.38v2.57c0 .25-.1.38-.3.38z"/></svg>'
        });
        Lampa.SettingsApi.addParam({
            component: 'imdb_omdb_settings',
            param: { name: 'imdb_omdb_key', type: 'input', values: '', default: '' },
            field: { name: 'API-ключ OMDb', description: 'Введите ваш ключ с omdbapi.com' },
            onChange: function () {
                Lampa.Storage.set('imdb_poster_cache_v15', {});
                Lampa.Noty.show('Ключ сохранен. Кэш рейтингов очищен.');
            }
        });
    }

    function start() {
        loadListenerExtensions(subscribeToEvents);
        addSettings();
    }

    if (window.appready) {
        start();
    } else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') start();
        });
    }
})();
