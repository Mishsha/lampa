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

    function saveRating(cacheKey, rating) {
        var c = Lampa.Storage.cache('imdb_poster_cache_v3', 1000, {});
        c[cacheKey] = rating;
        Lampa.Storage.set('imdb_poster_cache_v3', c);
    }

    function nextTask() {
        if (busy || !queue.length) return;
        busy = true;
        var task = queue.shift();
        processTask(task, function () {
            setTimeout(function () {
                busy = false;
                nextTask();
            }, 300);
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

        var cache = Lampa.Storage.cache('imdb_poster_cache_v3', 1000, {});
        if (cache[cacheKey]) {
            showBadge(view, cache[cacheKey]);
            delete inProgress[cacheKey];
            return done();
        }

        var net = new Lampa.Reguest();
        var type = detectType(data);
        var altType = type === 'tv' ? 'movie' : 'tv';

        function fetchOmdb(imdbId) {
            if (!imdbId) {
                delete inProgress[cacheKey];
                return done();
            }
            var host = 'www.' + 'omdbapi' + '.com';
            var query = '?' + 'apikey=' + encodeURIComponent(key) + '&i=' + encodeURIComponent(imdbId);
            var url = 'https://' + host + '/' + query;

            net.silent(url, function (res) {
                if (res && res.imdbRating && res.imdbRating !== 'N/A') {
                    saveRating(cacheKey, res.imdbRating);
                    $('.card').each(function () {
                        var d = this.card_data || $(this).data('item') || $(this).data('card');
                        if (d && d.id == data.id) showBadge($(this).find('.card__view'), res.imdbRating);
                    });
                }
                delete inProgress[cacheKey];
                done();
            }, function () {
                delete inProgress[cacheKey];
                done();
            });
        }

        function findId(t, fallback) {
            var apiUrl = Lampa.TMDB.api(t + '/' + data.id + '?api_key=' + Lampa.TMDB.key() + '&append_to_response=external_ids');
            net.silent(apiUrl, function (res) {
                var im = res && (res.imdb_id || (res.external_ids && res.external_ids.imdb_id));
                if (im) fetchOmdb(im);
                else if (fallback) findId(fallback, null);
                else {
                    delete inProgress[cacheKey];
                    done();
                }
            }, function () {
                if (fallback) findId(fallback, null);
                else {
                    delete inProgress[cacheKey];
                    done();
                }
            });
        }

        if (data.imdb_id) fetchOmdb(data.imdb_id);
        else findId(type, altType);
    }

    function enqueue(data, view) {
        if (!data || !data.id) return;
        var cacheKey = String(data.id);
        var cache = Lampa.Storage.cache('imdb_poster_cache_v3', 1000, {});

        if (cache[cacheKey]) {
            showBadge(view, cache[cacheKey]);
            return;
        }
        if (inProgress[cacheKey]) return;
        inProgress[cacheKey] = true;
        queue.push({ data: data, view: view, cacheKey: cacheKey });
        nextTask();
    }

    Lampa.Listener.follow('full', function (e) {
        if ((e.type === 'complite' || e.type === 'complete') && e.data && e.data.movie) {
            enqueue(e.data.movie, $());
        }
    });

    setInterval(function () {
        $('.card').each(function () {
            var view = $(this).find('.card__view');
            if (view.find('.imdb-poster-badge').length) return;
            var data = this.card_data || $(this).data('item') || $(this).data('card');
            if (data && data.id) enqueue(data, view);
        });
    }, 1200);
})();
