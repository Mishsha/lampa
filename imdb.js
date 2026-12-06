(function () {
    'use strict';

    var style = document.createElement('style');
    style.textContent = '.card__vote{display:none!important}.imdb-poster-badge{position:absolute;right:0.4em;bottom:0.4em;background:rgba(0,0,0,0.82);color:#f5c518;font-weight:700;font-size:0.85em;padding:0.15em 0.45em;border-radius:0.3em;z-index:10;pointer-events:none;line-height:1.2}';
    document.head.appendChild(style);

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
        if (typeof res === 'string') {
            try { return JSON.parse(res); } catch (e) { return null; }
        }
        return res;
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

        var c = Lampa.Storage.cache('imdb_poster_cache_v18', 1000, {});
        c[String(id)] = formatted;
        Lampa.Storage.set('imdb_poster_cache_v18', c);

        $('.card').each(function () {
            var d = this.card_data || $(this).data('item') || $(this).data('card');
            if (d && d.id == id) showBadge($(this).find('.card__view'), formatted);
        });
    }

    function getKnown(id) {
        var c = Lampa.Storage.cache('imdb_poster_cache_v18', 1000, {});
        return c[String(id)] || null;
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

    function loadImdb(data, view, cardEl) {
        var key = Lampa.Storage.get('ratings_omdb_key', '');
        if (!key || !data || !data.id) return;

        var id = String(data.id);
        var known = getKnown(id);
        if (known) {
            showBadge(view, known);
            return;
        }
        if (inProgress[id]) return;
        inProgress[id] = true;

        var t1 = detectType(data, cardEl);
        var t2 = t1 === 'tv' ? 'movie' : 'tv';
        var host = 'www.' + 'omdbapi' + '.com';

        function byId(imdbId, fallback) {
            if (!imdbId) return fallback ? fallback() : null;
            var q = '?' + 'apikey=' + encodeURIComponent(key) + '&i=' + encodeURIComponent(imdbId);
            getJson('https://' + host + '/' + q, function (res) {
                if (res && res.imdbRating && res.imdbRating !== 'N/A') saveAndDraw(id, res.imdbRating);
                else if (fallback) fallback();
            }, fallback);
        }

        function byType(t, fallback) {
            var u1 = Lampa.TMDB.api(t + '/' + id + '/external_ids?api_key=' + Lampa.TMDB.key());
            var u2 = Lampa.TMDB.api(t + '/' + id + '?api_key=' + Lampa.TMDB.key() + '&append_to_response=external_ids');
            getJson(u1, function (res) {
                if (res && res.imdb_id) byId(res.imdb_id, fallback);
                else {
                    getJson(u2, function (res2) {
                        var im2 = res2 && (res2.imdb_id || (res2.external_ids && res2.external_ids.imdb_id));
                        if (im2) byId(im2, fallback);
                        else if (fallback) fallback();
                    }, fallback);
                }
            }, function () {
                getJson(u2, function (res2) {
                    var im2 = res2 && (res2.imdb_id || (res2.external_ids && res2.external_ids.imdb_id));
                    if (im2) byId(im2, fallback);
                    else if (fallback) fallback();
                }, fallback);
            });
        }

        if (data.imdb_id) byId(data.imdb_id, function () { byType(t1, function () { byType(t2, null); }); });
        else byType(t1, function () { byType(t2, null); });
    }

    Lampa.Listener.follow('full', function (e) {
        if ((e.type === 'complite' || e.type === 'complete') && e.data && e.data.movie) {
            var mov = e.data.movie;
            [600, 2000].forEach(function (delay) {
                setTimeout(function () {
                    var act = Lampa.Activity.active();
                    var render = (e.object && e.object.activity && e.object.activity.render()) || (act && act.activity && act.activity.render());
                    if (!render) return;
                    var txt = render.find('.rate--imdb > div').eq(0).text().trim();
                    if (txt && !isNaN(parseFloat(txt)) && parseFloat(txt) > 0) saveAndDraw(mov.id, txt);
                }, delay);
            });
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
