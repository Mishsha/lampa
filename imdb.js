(function () {
    'use strict';

    var style = document.createElement('style');
    style.textContent = '.card__vote{display:none!important}.imdb-poster-badge{position:absolute;right:0.4em;bottom:0.4em;background:rgba(0,0,0,0.82);color:#f5c518;font-weight:700;font-size:0.85em;padding:0.15em 0.45em;border-radius:0.3em;z-index:10;pointer-events:none;line-height:1.2}';
    document.head.appendChild(style);

    var queue = [];
    var active = 0;
    var inProgress = {};
    var byPoster = {};
    var byTitle = {};

    function indexItem(it) {
        if (!it || !it.id) return;
        if (it.poster_path) {
            var file = String(it.poster_path).split('?')[0].split('/').pop();
            if (file) byPoster[file] = it;
        }
        var t = (it.title || it.name || '').toLowerCase().trim();
        var y = ((it.release_date || it.first_air_date || '') + '').slice(0, 4);
        if (t) {
            if (y) byTitle[t + '_' + y] = it;
            if (!byTitle[t]) byTitle[t] = it;
        }
    }

    function indexPayload(raw) {
        try {
            var obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
            if (!obj || typeof obj !== 'object') return;
            if (Array.isArray(obj.results)) obj.results.forEach(indexItem);
            if (Array.isArray(obj.items)) obj.items.forEach(indexItem);
            if (obj.recommendations && Array.isArray(obj.recommendations.results)) obj.recommendations.results.forEach(indexItem);
            if (obj.similar && Array.isArray(obj.similar.results)) obj.similar.results.forEach(indexItem);
        } catch (e) {}
    }

    $(document).ajaxSuccess(function (event, xhr, settings, data) {
        indexPayload(data || (xhr && xhr.responseText));
    });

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

    function findFullData(d) {
        var fav = Lampa.Storage.get('favorite', {});
        var list = (fav && Array.isArray(fav.card)) ? fav.card : [];
        for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].id == d.id) return list[i];
        }
        return d;
    }

    function resolveCardData(el, cardEl) {
        var data = el.card_data || cardEl.data('item') || cardEl.data('card');
        if (data && data.id) return data;

        var imgs = cardEl.find('img');
        for (var i = 0; i < imgs.length; i++) {
            var src = imgs[i].getAttribute('src') || imgs[i].getAttribute('data-src') || '';
            if (src) {
                var file = src.split('?')[0].split('/').pop();
                if (file && byPoster[file]) {
                    el.card_data = byPoster[file];
                    return byPoster[file];
                }
            }
        }

        var title = cardEl.find('.card__title').text().toLowerCase().trim();
        var age = cardEl.find('.card__age').text().trim().slice(0, 4);
        if (title) {
            var found = (age && byTitle[title + '_' + age]) || byTitle[title];
            if (found) {
                el.card_data = found;
                return found;
            }
        }
        return null;
    }

    function detectType(d, cardEl) {
        if (cardEl && cardEl.length) {
            var badge = cardEl.find('.card__type').text().toLowerCase();
            if (badge.indexOf('сериал') !== -1 || badge.indexOf('tv') !== -1) return 'tv';
            if (badge.indexOf('фильм') !== -1 || badge.indexOf('movie') !== -1) return 'movie';
        }
        var full = findFullData(d);
        if (full.method === 'tv' || full.type === 'tv' || full.media_type === 'tv' || full.name || full.original_name || full.first_air_date || full.number_of_seasons) return 'tv';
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
        var val = parseFloat(String(rating).replace(',', '.'));
        if (isNaN(val) || val <= 0) return;
        var formatted = val.toFixed(1);

        var c = Lampa.Storage.cache('imdb_poster_cache_v11', 1000, {});
        c[String(id)] = formatted;
        Lampa.Storage.set('imdb_poster_cache_v11', c);

        $('.card').each(function () {
            var cardEl = $(this);
            var d = resolveCardData(this, cardEl);
            if (d && d.id == id) showBadge(cardEl.find('.card__view'), formatted);
        });
    }

    function readRtgExact(id) {
        var rtg = Lampa.Storage.get('rtg_ratings_cache', {});
        var imdbCache = Lampa.Storage.get('rtg_imdb_cache', {});
        var keys = ['rtg_movie_' + id, 'rtg_tv_' + id];
        if (imdbCache['tv_' + id] && imdbCache['tv_' + id].imdb_id) keys.unshift('rtg_tv_' + imdbCache['tv_' + id].imdb_id);
        if (imdbCache['movie_' + id] && imdbCache['movie_' + id].imdb_id) keys.unshift('rtg_movie_' + imdbCache['movie_' + id].imdb_id);

        for (var i = 0; i < keys.length; i++) {
            var entry = rtg[keys[i]];
            if (entry && entry.data && entry.data.imdb_display) {
                var val = parseFloat(String(entry.data.imdb_display).replace(',', '.'));
                if (!isNaN(val) && val > 0) return val.toFixed(1);
            }
        }
        return null;
    }

    function readKnownRating(id) {
        var exact = readRtgExact(id);
        if (exact) {
            var c = Lampa.Storage.cache('imdb_poster_cache_v11', 1000, {});
            if (c[String(id)] !== exact) {
                c[String(id)] = exact;
                Lampa.Storage.set('imdb_poster_cache_v11', c);
            }
            return exact;
        }
        var c2 = Lampa.Storage.cache('imdb_poster_cache_v11', 1000, {});
        if (c2[String(id)]) return c2[String(id)];
        return null;
    }

    function getJson(url, ok, err) {
        var net = new Lampa.Reguest();
        net.silent(url, function (raw) {
            var data = parseJson(raw);
            if (data) ok(data);
            else if (err) err();
        }, function () {
            if (err) err();
        });
    }

    function pump() {
        while (active < 5 && queue.length) {
            active++;
            var task = queue.shift();
            processTask(task, function () {
                active--;
                pump();
            });
        }
    }

    function processTask(task, done) {
        var data = findFullData(task.data);
        var view = task.view;
        var cacheKey = String(data.id);
        var key = Lampa.Storage.get('ratings_omdb_key', '');

        var known = readKnownRating(cacheKey);
        if (known) {
            showBadge(view, known);
            delete inProgress[cacheKey];
            return done();
        }

        if (!key) {
            delete inProgress[cacheKey];
            return done();
        }

        var primaryType = task.type || detectType(data, null);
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

        var imdbCache = Lampa.Storage.get('rtg_imdb_cache', {});
        var savedImdb = data.imdb_id ||
            (imdbCache[primaryType + '_' + data.id] && imdbCache[primaryType + '_' + data.id].imdb_id) ||
            (imdbCache[secondaryType + '_' + data.id] && imdbCache[secondaryType + '_' + data.id].imdb_id);

        if (savedImdb) {
            queryOmdbById(savedImdb, function (rating) {
                applyAndSave(data.id, rating);
                finish();
            }, function () {
                tryType(primaryType, function () { tryType(secondaryType, finish); });
            });
        } else {
            tryType(primaryType, function () { tryType(secondaryType, finish); });
        }
    }

    function enqueue(data, view, cardEl) {
        if (!data || !data.id) return;
        indexItem(data);
        var cacheKey = String(data.id);
        var known = readKnownRating(cacheKey);

        if (known) {
            showBadge(view, known);
            return;
        }
        if (inProgress[cacheKey]) return;
        inProgress[cacheKey] = true;
        queue.push({ data: data, view: view, type: detectType(data, cardEl) });
        pump();
    }

    function bindRawCard(rawEl, data) {
        if (!rawEl || !data || !data.id) return;
        indexItem(data);
        var el = $(rawEl);
        if (!el.length) return;
        el[0].card_data = data;
        var view = el.find('.card__view');
        if (view.length) enqueue(data, view, el);
    }

    function hookLampa() {
        if (window.Lampa && Lampa.Maker && Lampa.Maker.map) {
            try {
                var cardMap = Lampa.Maker.map('Card');
                if (cardMap && cardMap.Card && !cardMap.Card._imdbHooked) {
                    cardMap.Card._imdbHooked = true;
                    ['onCreate', 'onBuild', 'onVisible'].forEach(function (fnName) {
                        if (typeof cardMap.Card[fnName] === 'function') {
                            var orig = cardMap.Card[fnName];
                            cardMap.Card[fnName] = function () {
                                var res = orig.apply(this, arguments);
                                if (this.data && this.html) bindRawCard(this.html, this.data);
                                return res;
                            };
                        }
                    });
                }
            } catch (e) {}
        }

        if (window.Lampa && Lampa.Card && !Lampa.Card._imdbHooked) {
            try {
                var OrigCard = Lampa.Card;
                Lampa.Card = function (data, params) {
                    var inst = new OrigCard(data, params);
                    try {
                        var rawEl = (inst.render && inst.render(true)) || inst.html;
                        if (rawEl && data && data.id) bindRawCard(rawEl, data);
                    } catch (e) {}
                    return inst;
                };
                Lampa.Card.prototype = OrigCard.prototype;
                Lampa.Card._imdbHooked = true;
            } catch (e) {}
        }
    }

    hookLampa();
    setTimeout(hookLampa, 1000);

    Lampa.Listener.follow('card', function (e) {
        var d = e.data || (e.object && e.object.data);
        var rawEl = (e.object && e.object.render && e.object.render(true)) || (e.object && e.object.html) || e.card;
        if (d && rawEl) bindRawCard(rawEl, d);
    });

    Lampa.Listener.follow('line', function (e) {
        if (e.items && Array.isArray(e.items)) {
            e.items.forEach(function (it) {
                if (!it) return;
                var d = it.data || it;
                if (d && d.id) indexItem(d);
                var rawEl = (it.render && it.render(true)) || it.html || it.card;
                if (d && rawEl) bindRawCard(rawEl, d);
            });
        }
    });

    Lampa.Listener.follow('full', function (e) {
        if ((e.type === 'complite' || e.type === 'complete') && e.data && e.data.movie) {
            var mov = e.data.movie;
            enqueue(mov, $(), null);
            [600, 1800, 3500].forEach(function (delay) {
                setTimeout(function () {
                    var exact = readRtgExact(mov.id);
                    if (exact) {
                        applyAndSave(mov.id, exact);
                        return;
                    }
                    var render = e.object && e.object.activity && $(e.object.activity.render());
                    if (!render || !render.length) return;
                    var el = render.find('.rate--imdb > div').eq(0);
                    var txt = el.length ? el.text().trim() : '';
                    if (txt && !isNaN(parseFloat(txt)) && parseFloat(txt) > 0) {
                        applyAndSave(mov.id, txt);
                    }
                }, delay);
            });
        }
    });

    setInterval(function () {
        $('.card').each(function () {
            var cardEl = $(this);
            var view = cardEl.find('.card__view');
            var data = resolveCardData(this, cardEl);
            if (!data || !data.id) return;
            var known = readKnownRating(data.id);
            if (known) {
                showBadge(view, known);
            } else if (!view.find('.imdb-poster-badge').length) {
                enqueue(data, view, cardEl);
            }
        });
    }, 500);

    setTimeout(function () {
        if (window.Lampa && Lampa.Noty) Lampa.Noty.show('IMDb постеры v23 загружен');
    }, 2000);
})();
