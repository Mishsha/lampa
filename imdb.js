(function () {
    'use strict';

    var style = document.createElement('style');
    style.textContent = '.card__vote{display:none!important}.imdb-poster-badge{position:absolute;right:0.4em;bottom:0.4em;background:rgba(0,0,0,0.82);color:#f5c518;font-weight:700;font-size:0.85em;padding:0.15em 0.45em;border-radius:0.3em;z-index:10;pointer-events:none;line-height:1.2}';
    document.head.appendChild(style);

    function showBadge(view, rating) {
        if (!rating || rating === 'N/A' || !view || !view.length) return;
        if (view.find('.imdb-poster-badge').length) return;
        view.append('<div class="imdb-poster-badge">IMDb ' + rating + '</div>');
    }

    function loadImdb(data, view) {
        var key = Lampa.Storage.get('ratings_omdb_key', '');
        if (!key || !data || !data.id) return;

        var type = (data.name || data.first_air_date) ? 'tv' : 'movie';
        var cacheKey = type + '_' + data.id;
        var cache = Lampa.Storage.cache('imdb_poster_cache', 1000, {});

        if (cache[cacheKey]) {
            if (cache[cacheKey] !== 'none') showBadge(view, cache[cacheKey]);
            return;
        }

        var net = new Lampa.Reguest();

        function fetchOmdb(imdbId) {
            if (!imdbId) return;
            var host = 'www.' + 'omdbapi' + '.com';
            var query = '?' + 'apikey=' + encodeURIComponent(key) + '&i=' + encodeURIComponent(imdbId);
            var url = 'https://' + host + '/' + query;
            net.silent(url, function (res) {
                var c = Lampa.Storage.cache('imdb_poster_cache', 1000, {});
                if (res && res.imdbRating && res.imdbRating !== 'N/A') {
                    c[cacheKey] = res.imdbRating;
                    Lampa.Storage.set('imdb_poster_cache', c);
                    showBadge(view, res.imdbRating);
                } else {
                    c[cacheKey] = 'none';
                    Lampa.Storage.set('imdb_poster_cache', c);
                }
            });
        }

        if (data.imdb_id) {
            fetchOmdb(data.imdb_id);
        } else {
            net.silent(Lampa.TMDB.api(type + '/' + data.id + '/external_ids?api_key=' + Lampa.TMDB.key()), function (res) {
                if (res && res.imdb_id) fetchOmdb(res.imdb_id);
            });
        }
    }

    setInterval(function () {
        $('.card:not([data-imdb-checked])').each(function () {
            var data = this.card_data || $(this).data('item') || $(this).data('card');
            if (data && data.id) {
                $(this).attr('data-imdb-checked', '1');
                loadImdb(data, $(this).find('.card__view'));
            }
        });
    }, 1000);
})();
