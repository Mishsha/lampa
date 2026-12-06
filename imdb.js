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

    function readRtgCache(id) {
        var rtg = Lampa.Storage.get('rtg_ratings_cache', {});
        var m = rtg['rtg_movie_' + id];
        if (m && m.data && m.data.imdb_display) return m.data.imdb_display;
        var t = rtg['rtg_tv_' + id];
        if (t && t.data && t.data.imdb_display) return t.data.imdb_display;

        var c = Lampa.Storage.cache('imdb_poster_cache_v9', 1000, {});
        return c[String(id)] || null;
    }

    function saveCache(id, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0') return;
        var c = Lampa.Storage.cache('imdb_poster_cache_v9', 1000, {});
        c[String(id)] = rating;
        Lampa.Storage.set('imdb_poster_cache_v9', c);
        $('.card').each(function () {
            var d = this.card_data || $(this).data('item') || $(this).data('card');
            if (d && d.id == id) showBadge($(this).find('.card__view'), rating);
        });
    }

    function detectType(d) {
        if (d.method === 'tv' || d.type === 'tv' || d.name || d.original_name || d.first_air_date || d.number_of_seasons) return 'tv';
        return 'movie';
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
        var data = task.data;
        var view = task.view;
        var id = String(data.id);
        var key = Lampa.Storage.get('ratings_omdb_key', '');

        var cached = readRtgCache(id);
        if (cached) {
            showBadge(view, cached);
            delete inProgress[id];
            return done();
        }
        if (!key) {
            delete inProgress[id];
            return done();
        }

        var t1 = detectType(data);
        var t2 = t1 === 'tv' ? 'movie' : 'tv';
        var tmdbKey = Lampa.TMDB.key();
        var host = 'www.' + 'omdbapi' + '.com';

        function finish() {
            delete inProgress[id];
            done();
        }

        function fetchOmdb(imdbId) {
            if (!imdbId) return finish();
            var q = '?' + 'apikey=' + encodeURIComponent(key) + '&i=' + encodeURIComponent(imdbId);
            new Lampa.Reguest().silent('https://' + host + '/' + q, function (res) {
                if (typeof res === 'string') { try { res = JSON.parse(res); } catch (e) {} }
                if (res && res.imdbRating && res.imdbRating !== 'N/A') saveCache(id, res.imdbRating);
                finish();
            }, finish);
        }

        var urls = [
            'https://themoviedb.org' + t1 + '/' + id + '/external_ids?api_key=' + tmdbKey,
            'https://themoviedb.org' + t2 + '/' + id + '/external_ids?api_key=' + tmdbKey,
            Lampa.TMDB.api(t1 + '/' + id + '/external_ids?api_key=' + tmdbKey),
            Lampa.TMDB.api(t2 + '/' + id + '/external_ids?api_key=' + tmdbKey)
        ];

        function tryNextUrl() {
            var u = urls.shift();
            if (!u) return finish();
            var req = new Lampa.Reguest();
            req.native(u, function (res) {
                if (typeof res === 'string') { try { res = JSON.parse(res); } catch (e) {} }
                if (res && res.imdb_id) fetchOmdb(res.imdb_id);
                else tryNextUrl();
            }, function () {
                req.silent(u, function (res) {
                    if (typeof res === 'string') { try { res = JSON.parse(res); } catch (e) {} }
                    if (res && res.imdb_id) fetchOmdb(res.imdb_id);
                    else tryNextUrl();
                }, tryNextUrl);
            });
        }

        var imdbCache = Lampa.Storage.get('rtg_imdb_cache', {});
        var savedImdb = (imdbCache['movie_' + id] && imdbCache['movie_' + id].imdb_id) || (imdbCache['tv_' + id] && imdbCache['tv_' + id].imdb_id) || data.imdb_id;

        if (savedImdb) fetchOmdb(savedImdb);
        else tryNextUrl();
    }

    function enqueue(data, view) {
        if (!data || !data.id) return;
        var id = String(data.id);
        var cached = readRtgCache(id);
        if (cached) {
            showBadge(view, cached);
            return;
        }
        if (inProgress[id]) return;
        inProgress[id] = true;
        queue.push({ data: data, view: view });
        nextTask();
    }

    setInterval(function () {
        $('.card').each(function () {
            var view = $(this).find('.card__view');
            if (view.find('.imdb-poster-badge').length) return;
            var data = this.card_data || $(this).data('item') || $(this).data('card');
            if (data && data.id) enqueue(data, view);
        });
    }, 800);
})();
