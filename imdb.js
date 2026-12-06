(function () {
    'use strict';

    var style = document.createElement('style');
    style.textContent = '.card__vote{display:none!important}.imdb-poster-badge{position:absolute;right:0.4em;bottom:0.4em;background:rgba(0,0,0,0.82);color:#f5c518;font-weight:700;font-size:0.85em;padding:0.15em 0.45em;border-radius:0.3em;z-index:10;pointer-events:none;line-height:1.2}';
    document.head.appendChild(style);

    var seen = {};

    function showBadge(view, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0' || !view || !view.length) return;
        var existing = view.find('.imdb-poster-badge');
        if (existing.length) {
            if (existing.text() !== 'IMDb ' + rating) existing.text('IMDb ' + rating);
            return;
        }
        view.append('<div class="imdb-poster-badge">IMDb ' + rating + '</div>');
    }

    function detectType(d, cardEl) {
        if (cardEl && cardEl.length && cardEl.text().toLowerCase().indexOf('сериал') !== -1) return 'tv';
        if (d.method === 'tv' || d.type === 'tv' || d.name || d.original_name || d.first_air_date || d.number_of_seasons) return 'tv';
        return 'movie';
    }

    function saveAndDraw(id, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0') return;
        var val = parseFloat(String(rating).replace(',', '.'));
        if (isNaN(val) || val <= 0) return;
        var formatted = val.toFixed(1);

        var c = Lampa.Storage.cache('imdb_poster_cache_v17', 1000, {});
        c[String(id)] = formatted;
        Lampa.Storage.set('imdb_poster_cache_v17', c);

        $('.card').each(function () {
            var d = this.card_data || $(this).data('item') || $(this).data('card');
            if (d && d.id == id) showBadge($(this).find('.card__view'), formatted);
        });
    }

    function getKnown(id) {
        var c = Lampa.Storage.cache('imdb_poster_cache_v17', 1000, {});
        if (c[String(id)]) return c[String(id)];

        var rtg = Lampa.Storage.get('rtg_ratings_cache', {});
        var imdbCache = Lampa.Storage.get('rtg_imdb_cache', {});
        var keys = ['rtg_tv_' + id, 'rtg_movie_' + id];
        if (imdbCache['tv_' + id] && imdbCache['tv_' + id].imdb_id) keys.unshift('rtg_tv_' + imdbCache['tv_' + id].imdb_id);
        if (imdbCache['movie_' + id] && imdbCache['movie_' + id].imdb_id) keys.unshift('rtg_movie_' + imdbCache['movie_' + id].imdb_id);

        for (var i = 0; i < keys.length; i++) {
            var e = rtg[keys[i]];
            if (e && e.data && e.data.imdb_display) {
                var v = parseFloat(e.data.imdb_display);
                if (!isNaN(v) && v > 0) return v.toFixed(1);
            }
        }
        return null;
    }

    function loadImdb(data, view, cardEl) {
        var key = Lampa.Storage.get('ratings_omdb_key', '');
        if (!key || !data || !data.id) return;

        var id = String(data.id);
        var known = getKnown(id);
        if (known) {
            showBadge(view, known);
            return;
        }
        if (seen[id]) return;
        seen[id] = true;

        var t1 = detectType(data, cardEl);
        var t2 = t1 === 'tv' ? 'movie' : 'tv';
        var net = new Lampa.Reguest();
        var host = 'www.' + 'omdbapi' + '.com';

        function byId(imdbId, fallback) {
            if (!imdbId) return fallback ? fallback() : null;
            var q = '?' + 'apikey=' + encodeURIComponent(key) + '&i=' + encodeURIComponent(imdbId);
            net.silent('https://' + host + '/' + q, function (res) {
                if (typeof res === 'string') { try { res = JSON.parse(res); } catch (e) {} }
                if (res && res.imdbRating && res.imdbRating !== 'N/A') saveAndDraw(id, res.imdbRating);
                else if (fallback) fallback();
            }, fallback);
        }

        function byType(t, fallback) {
            net.silent(Lampa.TMDB.api(t + '/' + id + '/external_ids?api_key=' + Lampa.TMDB.key()), function (res) {
                if (typeof res === 'string') { try { res = JSON.parse(res); } catch (e) {} }
                if (res && res.imdb_id) byId(res.imdb_id, fallback);
                else if (fallback) fallback();
            }, fallback);
        }

        if (data.imdb_id) byId(data.imdb_id, function () { byType(t1, function () { byType(t2, null); }); });
        else byType(t1, function () { byType(t2, null); });
    }

    Lampa.Listener.follow('full', function (e) {
        if ((e.type === 'complite' || e.type === 'complete') && e.data && e.data.movie) {
            var mov = e.data.movie;
            setTimeout(function () {
                var act = Lampa.Activity.active();
                var render = (e.object && e.object.activity && e.object.activity.render()) || (act && act.activity && act.activity.render());
                if (!render) return;
                var txt = render.find('.rate--imdb > div').eq(0).text().trim();
                if (txt && !isNaN(parseFloat(txt)) && parseFloat(txt) > 0) saveAndDraw(mov.id, txt);
            }, 600);
        }
    });

    setInterval(function () {
        $('.card').each(function () {
            var cardEl = $(this);
            var view = cardEl.find('.card__view');
            var data = this.card_data || cardEl.data('item') || cardEl.data('card');
            if (!data || !data.id) return;
            var known = getKnown(data.id);
            if (known) showBadge(view, known);
            else if (!view.find('.imdb-poster-badge').length) loadImdb(data, view, cardEl);
        });
    }, 500);
})();
