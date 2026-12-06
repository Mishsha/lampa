(function () {
    'use strict';

    var style = document.createElement('style');
    style.textContent = '.card__vote{display:none!important}.imdb-poster-badge{position:absolute;right:0.4em;bottom:0.4em;background:rgba(0,0,0,0.82);color:#f5c518;font-weight:700;font-size:0.85em;padding:0.15em 0.45em;border-radius:0.3em;z-index:10;pointer-events:none;line-height:1.2}';
    document.head.appendChild(style);

    var active = 0;
    var queue = [];
    var seen = {};

    function showBadge(view, rating) {
        if (!rating || rating === 'N/A' || !view || !view.length) return;
        if (view.find('.imdb-poster-badge').length) return;
        view.append('<div class="imdb-poster-badge">IMDb ' + rating + '</div>');
    }

    function detectType(d, cardEl) {
        if (d.method === 'tv' || d.type === 'tv' || d.name || d.original_name || d.first_air_date || d.number_of_seasons || d.seasons || d.origin_country) return 'tv';
        var badge = cardEl ? cardEl.find('.card__type').text().toLowerCase() : '';
        if (badge.indexOf('сериал') !== -1 || badge.indexOf('tv') !== -1) return 'tv';
        return 'movie';
    }

    function getCached(cacheKey) {
        var c = Lampa.Storage.cache('imdb_poster_cache_v4', 1000, {});
        if (c[cacheKey]) return c[cacheKey];
        var rtg = Lampa.Storage.get('rtg_cache', {});
        if (rtg[cacheKey] && rtg[cacheKey].data && rtg[cacheKey].data.imdb_display) {
            return rtg[cacheKey].data.imdb_display;
        }
        return null;
    }

    function saveCached(cacheKey, rating) {
        var c = Lampa.Storage.cache('imdb_poster_cache_v4', 1000, {});
        c[cacheKey] = rating;
        Lampa.Storage.set('imdb_poster_cache_v4', c);
    }

    function pump() {
        while (active < 4 && queue.length) {
            active++;
            var task = queue.shift();
            runTask(task, function () {
                active--;
                pump();
            });
        }
    }

    function runTask(task, done) {
        var data = task.data;
        var type = task.type;
        var cacheKey = task.cacheKey;
        var key = Lampa.Storage.get('ratings_omdb_key', '');

        if (!key) return done();

        var cached = getCached(cacheKey);
        if (cached) {
            showBadge(task.view, cached);
            return done();
        }

        var net = new Lampa.Reguest();

        function fetchOmdb(imdbId) {
            if (!imdbId) return done();
            var host = 'www.' + 'omdbapi' + '.com';
            var query = '?' + 'apikey=' + encodeURIComponent(key) + '&i=' + encodeURIComponent(imdbId);
            net.silent('https://' + host + '/' + query, function (res) {
                if (res && res.imdbRating && res.imdbRating !== 'N/A') {
                    saveCached(cacheKey, res.imdbRating);
                    $('.card').each(function () {
                        var d = this.card_data || $(this).data('item') || $(this).data('card');
                        if (d && d.id == data.id) showBadge($(this).find('.card__view'), res.imdbRating);
                    });
                }
                done();
            }, done);
        }

        if (data.imdb_id) {
            fetchOmdb(data.imdb_id);
        } else {
            var url = Lampa.TMDB.api(type + '/' + data.id + '/external_ids?api_key=' + Lampa.TMDB.key());
            net.silent(url, function (res) {
                if (res && res.imdb_id) fetchOmdb(res.imdb_id);
                else done();
            }, done);
        }
    }

    function scan() {
        $('.card').each(function () {
            var cardEl = $(this);
            var view = cardEl.find('.card__view');
            if (view.find('.imdb-poster-badge').length) return;

            var data = this.card_data || cardEl.data('item') || cardEl.data('card');
            if (!data || !data.id) return;

            var type = detectType(data, cardEl);
            var cacheKey = type + '_' + data.id;
            var cached = getCached(cacheKey);

            if (cached) {
                showBadge(view, cached);
                return;
            }
            if (seen[cacheKey]) return;
            seen[cacheKey] = true;
            queue.push({ data: data, view: view, type: type, cacheKey: cacheKey });
            pump();
        });
    }

    setInterval(scan, 800);
})();
