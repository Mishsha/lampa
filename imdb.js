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

    function detectType(d) {
        if (d.method === 'tv' || d.type === 'tv' || d.name || d.original_name || d.first_air_date || d.number_of_seasons) return 'tv';
        return 'movie';
    }

    function applyAndSave(data, cacheKey, rating) {
        var c = Lampa.Storage.cache('imdb_poster_cache_v4', 1000, {});
        c[cacheKey] = rating;
        Lampa.Storage.set('imdb_poster_cache_v4', c);
        $('.card').each(function () {
            var d = this.card_data || $(this).data('item') || $(this).data('card');
            if (d && d.id == data.id) showBadge($(this).find('.card__view'), rating);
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
            }, 150);
        });
    }

    function processTask(task, done) {
        var data = task.data;
        var view = task.view;
        var cacheKey = task.cacheKey;
        var key = Lampa.Storage.get('ratings_omdb_key', '');

        if (!key) {
            delete inProgress[cacheKey];
            return done();
        }

        var cache = Lampa.Storage.cache('imdb_poster_cache_v4', 1000, {});
        if (cache[cacheKey]) {
            showBadge(view, cache[cacheKey]);
            delete inProgress[cacheKey];
            return done();
        }

        var net = new Lampa.Reguest();
        var type = detectType(data);
        var altType = type === 'tv' ? 'movie' : 'tv';
        var host = 'www.' + 'omdbapi' + '.com';

        function finish() {
            delete inProgress[cacheKey];
            done();
        }

        function fetchByTitle() {
            var title = data.original_name || data.original_title || data.name || data.title;
            if (!title) return finish();
            var year = ((data.first_air_date || data.release_date || '') + '').slice(0, 4);
            var q = '?' + 'apikey=' + encodeURIComponent(key) + '&t=' + encodeURIComponent(title) + (year ? '&y=' + year : '');
            net.silent('https://' + host + '/' + q, function (res) {
                if (res && res.imdbRating && res.imdbRating !== 'N/A') applyAndSave(data, cacheKey, res.imdbRating);
                finish();
            }, finish);
        }

        function fetchOmdb(imdbId) {
            if (!imdbId) return fetchByTitle();
            var q = '?' + 'apikey=' + encodeURIComponent(key) + '&i=' + encodeURIComponent(imdbId);
            net.silent('https://' + host + '/' + q, function (res) {
                if (res && res.imdbRating && res.imdbRating !== 'N/A') {
                    applyAndSave(data, cacheKey, res.imdbRating);
                    finish();
                } else {
                    fetchByTitle();
                }
            }, fetchByTitle);
        }

        function findId(t, fallback) {
            var url = Lampa.TMDB.api(t + '/' + data.id + '/external_ids?api_key=' + Lampa.TMDB.key());
            net.silent(url, function (res) {
                if (res && res.imdb_id) fetchOmdb(res.imdb_id);
                else if (fallback) findId(fallback, null);
                else fetchByTitle();
            }, function () {
                if (fallback) findId(fallback, null);
                else fetchByTitle();
            });
        }

        if (data.imdb_id) fetchOmdb(data.imdb_id);
        else findId(type, altType);
    }

    function enqueue(data, view) {
        if (!data || !data.id) return;
        var cacheKey = String(data.id);
        var cache = Lampa.Storage.cache('imdb_poster_cache_v4', 1000, {});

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
    }, 1000);
})();
