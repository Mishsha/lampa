(function () {
    'use strict';

    if (window.imdb_omdb_poster_loaded) return;
    window.imdb_omdb_poster_loaded = true;

    // ===== Стили =====
    var style = document.createElement('style');
    style.textContent =
        '.card__vote{display:none!important}' +
        '.imdb-poster-badge{position:absolute;right:0.4em;bottom:0.4em;background:rgba(0,0,0,0.82);color:#f5c518;font-weight:700;font-size:0.85em;padding:0.15em 0.45em;border-radius:0.3em;z-index:10;pointer-events:none;line-height:1.2}';
    document.head.appendChild(style);

    // ===== Утилиты =====
    function getOmdbKey() {
        return Lampa.Storage.get('ratings_omdb_key', '');
    }

    function getCached(id) {
        var c = Lampa.Storage.cache('imdb_omdb_poster_v2', 2000, {});
        return c[String(id)] || null;
    }

    function setCached(id, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0') return;
        var c = Lampa.Storage.cache('imdb_omdb_poster_v2', 2000, {});
        c[String(id)] = rating;
        Lampa.Storage.set('imdb_omdb_poster_v2', c);
    }

    function parseJson(res) {
        if (typeof res === 'string') {
            try { return JSON.parse(res); } catch (e) { return null; }
        }
        return res;
    }

    function buildTmdbUrl(path, extra) {
        var base = Lampa.TMDB.api(path);
        var sep = base.indexOf('?') !== -1 ? '&' : '?';
        if (base.indexOf('api_key=') === -1) {
            base += sep + 'api_key=' + Lampa.TMDB.key();
            sep = '&';
        }
        if (extra) base += sep + extra;
        return base;
    }

    function getJson(url, ok, err) {
        var net = new Lampa.Reguest();
        net.silent(url, function (raw) {
            var d = parseJson(raw);
            if (d) ok(d); else if (err) err();
        }, function () { if (err) err(); });
    }

    function showBadge(card, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0') return;
        var view = card.render().find('.card__view');
        if (!view.length) return;
        var ex = view.find('.imdb-poster-badge');
        if (ex.length) {
            if (ex.text() !== 'IMDb ' + rating) ex.text('IMDb ' + rating);
        } else {
            view.append('<div class="imdb-poster-badge">IMDb ' + rating + '</div>');
        }
    }

    // ===== Очередь =====
    var queue = [], busy = false, inProgress = {};

    function next() {
        if (busy || !queue.length) return;
        busy = true;
        var t = queue.shift();
        process(t, function () {
            setTimeout(function () { busy = false; next(); }, 150);
        });
    }

    function process(task, done) {
        var card = task.card, data = card.data;
        if (!data || !data.id) return done();

        var id = String(data.id);
        var key = getOmdbKey();

        var cached = getCached(id);
        if (cached) { showBadge(card, cached); delete inProgress[id]; return done(); }
        if (!key) { delete inProgress[id]; return done(); }

        var isTv = !!(data.name || data.original_name || data.first_air_date || data.number_of_seasons);
        var pType = isTv ? 'tv' : 'movie';
        var sType = isTv ? 'movie' : 'tv';

        function finish() { delete inProgress[id]; done(); }

        function omdb(imdbId, ok, fail) {
            if (!imdbId) return fail();
            getJson('https://www.omdbapi.com/?apikey=' + encodeURIComponent(key) + '&i=' + encodeURIComponent(imdbId), function (res) {
                if (res && res.imdbRating && res.imdbRating !== 'N/A') ok(res.imdbRating); else fail();
            }, fail);
        }

        function tryType(type, fail) {
            var u1 = buildTmdbUrl(type + '/' + data.id + '/external_ids');
            getJson(u1, function (r) {
                if (r && r.imdb_id) {
                    omdb(r.imdb_id, function (rating) { setCached(id, rating); showBadge(card, rating); finish(); }, fail);
                } else {
                    var u2 = buildTmdbUrl(type + '/' + data.id, 'append_to_response=external_ids');
                    getJson(u2, function (r2) {
                        var iid = r2 && (r2.imdb_id || (r2.external_ids && r2.external_ids.imdb_id));
                        if (iid) omdb(iid, function (rating) { setCached(id, rating); showBadge(card, rating); finish(); }, fail);
                        else fail();
                    }, fail);
                }
            }, function () {
                var u2 = buildTmdbUrl(type + '/' + data.id, 'append_to_response=external_ids');
                getJson(u2, function (r2) {
                    var iid = r2 && (r2.imdb_id || (r2.external_ids && r2.external_ids.imdb_id));
                    if (iid) omdb(iid, function (rating) { setCached(id, rating); showBadge(card, rating); finish(); }, fail);
                    else fail();
                }, fail);
            });
        }

        tryType(pType, function () { tryType(sType, finish); });
    }

    function enqueue(card) {
        var data = card.data;
        if (!data || !data.id) return;
        var id = String(data.id);
        var cached = getCached(id);
        if (cached) { showBadge(card, cached); return; }
        if (inProgress[id]) return;
        inProgress[id] = true;
        queue.push({ card: card });
        next();
    }

    // ===== Ключевая точка: загрузка listener-extensions.js =====
    function loadListenerExtensions(cb) {
        if (window.lampa_listener_extensions) { cb(); return; }
        var s = document.createElement('script');
        s.src = 'https://levende.github.io/lampa-plugins/listener-extensions.js';
        s.onload = function () {
            // Ждём, пока флаг действительно установится
            var tries = 0;
            var t = setInterval(function () {
                tries++;
                if (window.lampa_listener_extensions || tries > 20) {
                    clearInterval(t);
                    cb();
                }
            }, 100);
        };
        s.onerror = function () { cb(); };
        document.head.appendChild(s);
    }

    // ===== Основная логика =====
    function start() {
        loadListenerExtensions(function () {
            Lampa.Listener.follow('card', function (e) {
                if (e.type !== 'build' || !e.object) return;
                enqueue(e.object);
            });

            // На случай, если какие-то карточки уже отрисованы до патча
            setTimeout(function () {
                $('.card').each(function () {
                    var inst = $(this).data('card') || this.card;
                    if (inst && inst.data) enqueue(inst);
                });
            }, 800);
        });
    }

    if (window.appready) {
        start();
    } else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') start();
        });
    }

    // При возврате из карточки — повторно рисуем из кэша
    Lampa.Listener.follow('activity', function (e) {
        if (e.type !== 'start') return;
        setTimeout(function () {
            $('.card').each(function () {
                var inst = $(this).data('card') || this.card;
                if (!inst || !inst.data || !inst.data.id) return;
                var cached = getCached(inst.data.id);
                if (cached) showBadge(inst, cached);
            });
        }, 400);
    });

    console.log('[IMDb OMDb Poster] loaded');
})();
