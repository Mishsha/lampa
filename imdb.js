(function () {
    'use strict';

    var style = document.createElement('style');
    style.textContent = '.card__vote{display:none!important}.imdb-poster-badge{position:absolute;right:0.4em;bottom:0.4em;background:rgba(0,0,0,0.82);color:#f5c518;font-weight:700;font-size:0.85em;padding:0.15em 0.45em;border-radius:0.3em;z-index:10;pointer-events:none;line-height:1.2}';
    document.head.appendChild(style);

    var queue = [];
    var busy = false;
    var inProgress = {};

    function showBadge(view, rating) {
        if (!rating || rating === 'N/A' || !view || !view.length) return;
        if (view.find('.imdb-poster-badge').length) return;
        view.append('<div class="imdb-poster-badge">IMDb ' + rating + '</div>');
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

    function applyAndSave(data, cacheKey, rating) {
        var c = Lampa.Storage.cache('imdb_poster_cache_v5', 1000, {});
        c[cacheKey] = rating;
        Lampa.Storage.set('imdb_poster_cache_v5', c);
        $('.card').each(function () {
            var d = this.card_data || $(this).data('item') || $(this).data('card');
            if (d && d.id == data.id) showBadge($(this).find('.card__view'), rating);
        });
    }

    function reqJson(url, ok, err) {
        var net = new Lampa.Reguest();
        net.native(url, ok, function () {
            net.silent(url, ok, err || function () {});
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
            }, 120);
        });
    }

    function processTask(task, done) {
        var data = findFullData(task.data);
        var view = task.view;
        var cacheKey = task.cacheKey;
        var key = Lampa.Storage.get('ratings_omdb_key', '');

        if (!key) {
            delete inProgress[cacheKey];
            return done();
        }

        var cache = Lampa.Storage.cache('imdb_poster_cache_v5', 1000, {});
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
            reqJson('https://' + host + '/' + q, function (res) {
                if (res && res.imdbRating && res.imdbRating !== 'N/A') onSuccess(res.imdbRating);
                else onFail();
            }, onFail);
        }

        function tryType(t, onFail) {
            var url = Lampa.TMDB.api(t + '/' + data.id + '/external_ids?api_key=' + Lampa.TMDB.key());
            reqJson(url, function (res) {
                if (res && res.imdb_id) {
                    queryOmdbById(res.imdb_id, function (rating) {
                        applyAndSave(data, cacheKey, rating);
                        finish();
                    }, onFail);
                } else {
                    onFail();
                }
            }, onFail);
        }

        if (data.imdb_id) {
            queryOmdbById(data.imdb_id, function (rating) {
                applyAndSave(data, cacheKey, rating);
                finish();
            }, function () {
                tryType(primaryType, function () {
                    tryType(secondaryType, finish);
                });
            });
        } else {
            tryType(primaryType, function () {
                tryType(secondaryType, finish);
            });
        }
    }

    function enqueue(data, view) {
        if (!data || !data.id) return;
        var cacheKey = String(data.id);
        var cache = Lampa.Storage.cache('imdb_poster_cache_v5', 1000, {});

        if (cache[cacheKey]) {
            showBadge(view, cache[cacheKey]);
            return;
        }
        if (inProgress[cacheKey]) return;
        inProgress[cacheKey] = true;
        queue.push({ data: data, view: view, cacheKey: cacheKey });
        nextTask();
    }

    setInterval(function () {
        $('.card').each(function () {
            var view = $(this).find('.card__view');
            if (view.find('.imdb-poster-badge').length) return;
            var data = this.card_data || $(this).data('item') || $(this).data('card');
            if (data && data.id) enqueue(data, view);
        });
    }, 900);
})();
