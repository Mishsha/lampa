(function () {
    'use strict';

    var style = document.createElement('style');
    style.textContent = '.card__vote{display:none!important}.imdb-poster-badge{position:absolute;right:0.4em;bottom:0.4em;background:rgba(0,0,0,0.82);color:#f5c518;font-weight:700;font-size:0.85em;padding:0.15em 0.45em;border-radius:0.3em;z-index:10;pointer-events:none;line-height:1.2}';
    document.head.appendChild(style);

    var queue = [];
    var busy = false;
    var inProgress = {};

    function showBadge(view, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0' || !view || !view.length) return;
        if (view.find('.imdb-poster-badge').length) return;
        view.append('<div class="imdb-poster-badge">IMDb ' + rating + '</div>');
    }

    function parseJson(res) {
        if (typeof res === 'string') {
            try { return JSON.parse(res); } catch (e) { return null; }
        }
        return res;
    }

    function findFullData(d) {
        var fav = Lampa.Storage.get('favorite', {});
        var list = (fav && Array.isArray(fav.card)) ? fav.card : [];
        for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].id == d.id) return list[i];
        }
        return d;
    }

    function detectType(d) {
        var full = findFullData(d);
        if (full.method === 'tv' || full.type === 'tv' || full.name || full.original_name || full.first_air_date || full.number_of_seasons) return 'tv';
        return 'movie';
    }

    function buildTmdbUrl(path, extraParams) {
        var base = Lampa.TMDB.api(path);
        var sep = base.indexOf('?') !== -1 ? '&' : '?';
        if (base.indexOf('api_key=') === -1) {
            base += sep + 'api_key=' + Lampa.TMDB.key();
            sep = '&';
        }
        if (extraParams) base += sep + extraParams;
        return base;
    }

    function applyAndSave(id, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0') return;
        var c = Lampa.Storage.cache('imdb_poster_cache_v10', 1000, {});
        c[String(id)] = rating;
        Lampa.Storage.set('imdb_poster_cache_v10', c);
        $('.card').each(function () {
            var d = this.card_data || $(this).data('item') || $(this).data('card');
            if (d && d.id == id) showBadge($(this).find('.card__view'), rating);
        });
    }

    function getJson(url, ok, err) {
        var net = new Lampa.Reguest();
        net.native(url, function (raw) {
            var data = parseJson(raw);
            if (data) ok(data);
            else {
                net.silent(url, function (raw2) {
                    var data2 = parseJson(raw2);
                    if (data2) ok(data2);
                    else if (err) err();
                }, function () { if (err) err(); });
            }
        }, function () {
            net.silent(url, function (raw2) {
                var data2 = parseJson(raw2);
                if (data2) ok(data2);
                else if (err) err();
            }, function () { if (err) err(); });
        });
    }

    function nextTask() {
        if (busy || !queue.length) return;
        busy = true;
        var task = queue.shift();
        processTask(task, function () {
            setTimeout(function () {
                busy = false;
                nextTask();
            }, 100);
        });
    }

    function processTask(task, done) {
        var data = findFullData(task.data);
        var view = task.view;
        var cacheKey = String(data.id);
        var key = Lampa.Storage.get('ratings_omdb_key', '');

        if (!key) {
            delete inProgress[cacheKey];
            return done();
        }

        var cache = Lampa.Storage.cache('imdb_poster_cache_v10', 1000, {});
        if (cache[cacheKey]) {
            showBadge(view, cache[cacheKey]);
            delete inProgress[cacheKey];
            return done();
        }

        var primaryType = detectType(data);
        var secondaryType = primaryType === 'tv' ? 'movie' : 'tv';
        var host = 'www.' + 'omdbapi' + '.com';

        function finish() {
            delete inProgress[cacheKey];
            done();
        }

        function queryOmdbById(imdbId, onSuccess, onFail) {
            if (!imdbId) return onFail();
            var q = '?' + 'apikey=' + encodeURIComponent(key) + '&i=' + encodeURIComponent(imdbId);
            getJson('https://' + host + '/' + q, function (res) {
                if (res && res.imdbRating && res.imdbRating !== 'N/A') onSuccess(res.imdbRating);
                else onFail();
            }, onFail);
        }

        function queryOmdbByTitle(onFail) {
            var title = data.original_name || data.original_title;
            if (!title) return onFail();
            var q = '?' + 'apikey=' + encodeURIComponent(key) + '&t=' + encodeURIComponent(title);
            getJson('https://' + host + '/' + q, function (res) {
                if (res && res.imdbRating && res.imdbRating !== 'N/A') {
                    applyAndSave(data.id, res.imdbRating);
                    finish();
                } else {
                    onFail();
                }
            }, onFail);
        }

        function tryType(t, onFail) {
            var u1 = buildTmdbUrl(t + '/' + data.id + '/external_ids');
            var u2 = buildTmdbUrl(t + '/' + data.id, 'append_to_response=external_ids');
            getJson(u1, function (res) {
                var im = res && res.imdb_id;
                if (im) {
                    queryOmdbById(im, function (rating) { applyAndSave(data.id, rating); finish(); }, onFail);
                } else {
                    getJson(u2, function (res2) {
                        var im2 = res2 && (res2.imdb_id || (res2.external_ids && res2.external_ids.imdb_id));
                        if (im2) queryOmdbById(im2, function (rating) { applyAndSave(data.id, rating); finish(); }, onFail);
                        else onFail();
                    }, onFail);
                }
            }, function () {
                getJson(u2, function (res2) {
                    var im2 = res2 && (res2.imdb_id || (res2.external_ids && res2.external_ids.imdb_id));
                    if (im2) queryOmdbById(im2, function (rating) { applyAndSave(data.id, rating); finish(); }, onFail);
                    else onFail();
                }, onFail);
            });
        }

        if (data.imdb_id) {
            queryOmdbById(data.imdb_id, function (rating) {
                applyAndSave(data.id, rating);
                finish();
            }, function () {
                tryType(primaryType, function () {
                    tryType(secondaryType, function () { queryOmdbByTitle(finish); });
                });
            });
        } else {
            tryType(primaryType, function () {
                tryType(secondaryType, function () { queryOmdbByTitle(finish); });
            });
        }
    }

    function enqueue(data, view) {
        if (!data || !data.id) return;
        var cacheKey = String(data.id);
        var cache = Lampa.Storage.cache('imdb_poster_cache_v10', 1000, {});

        if (cache[cacheKey]) {
            showBadge(view, cache[cacheKey]);
            return;
        }
        if (inProgress[cacheKey]) return;
        inProgress[cacheKey] = true;
        queue.push({ data: data, view: view });
        nextTask();
    }

    Lampa.Listener.follow('full', function (e) {
        if ((e.type === 'complite' || e.type === 'complete') && e.data && e.data.movie) {
            var mov = e.data.movie;
            enqueue(mov, $());
            [800, 2500].forEach(function (delay) {
                setTimeout(function () {
                    var render = e.object && e.object.activity && e.object.activity.render();
                    if (!render) return;
                    var el = render.find('.rate--imdb > div').eq(0);
                    var txt = el.length ? el.text().trim() : '';
                    if (txt && !isNaN(parseFloat(txt)) && parseFloat(txt) > 0) {
                        applyAndSave(mov.id, parseFloat(txt).toFixed(1));
                    }
                }, delay);
            });
        }
    });

    setInterval(function () {
        $('.card').each(function () {
            var view = $(this).find('.card__view');
            if (view.find('.imdb-poster-badge').length) return;
            var data = this.card_data || $(this).data('item') || $(this).data('card');
            if (data && data.id) enqueue(data, view);
        });
    }, 800);
})();
