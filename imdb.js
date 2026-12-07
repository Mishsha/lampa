(function () {
    'use strict';

    if (window.imdb_ultimate_fix_v2_loaded) return;
    window.imdb_ultimate_fix_v2_loaded = true;

    // ===== 1. СТИЛИ =====
    var style = document.createElement('style');
    style.textContent = `
        /* Скрываем стандартный рейтинг на постерах */
        .card__vote { display: none !important; }
        
        /* Скрываем стандартные рейтинги внутри карточки (TMDB, Lampa, Кинопоиск) */
        .rate--tmdb { display: none !important; }
        .rate--lampa { display: none !important; }
        .rate--kp { display: none !important; }

        /* Наш красивый бейдж на постере */
        .imdb-poster-badge {
            position: absolute;
            right: 0.4em;
            bottom: 0.4em;
            background: rgba(0,0,0,0.82);
            color: #f5c518;
            font-weight: 700;
            font-size: 0.85em;
            padding: 0.15em 0.45em;
            border-radius: 0.3em;
            z-index: 10;
            pointer-events: none;
            line-height: 1.2;
        }

        /* Стиль для нашего рейтинга внутри карточки */
        .custom-imdb-rate {
            display: inline-flex;
            align-items: center;
            background: rgba(245, 197, 24, 0.15);
            border: 1px solid #f5c518;
            color: #f5c518;
            border-radius: 4px;
            padding: 2px 8px;
            font-size: 0.9em;
            font-weight: bold;
            margin-right: 10px;
            vertical-align: middle;
        }
        .custom-imdb-rate span { margin-left: 4px; color: #fff; }
    `;
    document.head.appendChild(style);

    var queue = [];
    var busy = false;
    var inProgress = {};

    // ===== 2. ФУНКЦИИ =====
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

    function detectType(d, cardEl) {
        if (cardEl && cardEl.length) {
            var badge = cardEl.find('.card__type').text().toLowerCase();
            if (badge.indexOf('сериал') !== -1 || badge.indexOf('tv') !== -1) return 'tv';
            if (badge.indexOf('фильм') !== -1 || badge.indexOf('movie') !== -1) return 'movie';
        }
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
        var val = parseFloat(String(rating).replace(',', '.'));
        if (isNaN(val) || val <= 0) return;
        var formatted = val.toFixed(1);

        var c = Lampa.Storage.cache('imdb_poster_cache_v11', 1000, {});
        c[String(id)] = formatted;
        Lampa.Storage.set('imdb_poster_cache_v11', c);

        $('.card').each(function () {
            var cardEl = $(this);
            var inst = cardEl.data('card') || this.card;
            var d = (inst && inst.data) || cardEl.data('item') || this.card_data;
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
        var cacheKey = String(data.id);
        var known = readKnownRating(cacheKey);

        if (known) {
            showBadge(view, known);
            return;
        }
        if (inProgress[cacheKey]) return;
        inProgress[cacheKey] = true;
        queue.push({ data: data, view: view, type: detectType(data, cardEl) });
        nextTask();
    }

    // ===== 3. ПАТЧ КАРТОЧЕК =====
    function patchCard() {
        if (!Lampa.Card || !Lampa.Card.prototype) {
            setTimeout(patchCard, 500);
            return;
        }
        var originalBuild = Lampa.Card.prototype.build;
        if (originalBuild.__imdb_patched) return;
        originalBuild.__imdb_patched = true;

        Lampa.Card.prototype.build = function () {
            var result = originalBuild.apply(this, arguments);
            try {
                if (this.data && this.render) {
                    var el = this.render()[0];
                    if (el) {
                        el.card_data = this.data; // Прокидываем данные в DOM
                    }
                }
            } catch (e) {}
            return result;
        };
    }

    // ===== 4. РЕНДЕР ВНУТРИ КАРТОЧКИ (Улучшенный) =====
    function renderInside(movie, render, rating) {
        if (!rating || !render) return;
        
        // Если уже вставили — просто обновляем цифру
        var existing = render.find('.custom-imdb-rate');
        if (existing.length) {
            existing.find('span').text(rating);
            return;
        }

        // Создаем красивый бейдж
        var html = '<div class="custom-imdb-rate">IMDb <span>' + rating + '</span></div>';
        
        // Ищем, куда вставить. Блок с годом/страной есть почти всегда.
        var infoBox = render.find('.full-start__info');
        var tagBox = render.find('.full-start__tags');

        if (infoBox.length) {
            infoBox.prepend(html);
        } else if (tagBox.length) {
            tagBox.before(html);
        } else {
            // Крайний случай — вставляем прямо под названием
            render.find('.full-start__title').after(html);
        }
    }

    // ===== 5. ОТКРЫТИЕ КАРТОЧКИ =====
    Lampa.Listener.follow('full', function (e) {
        if ((e.type === 'complite' || e.type === 'complete') && e.data && e.data.movie) {
            var mov = e.data.movie;
            var render = e.object && e.object.activity && e.object.activity.render();
            if (!render) return;

            // Пытаемся взять из кэша
            var known = readKnownRating(mov.id);
            if (known) {
                renderInside(mov, render, known);
            }

            // В любом случае запускаем проверку/скачивание
            enqueue(mov, $(), null);

            // И ждем, пока скачается, чтобы вставить (если не было в кэше)
            var attempts = 0;
            var timer = setInterval(function() {
                attempts++;
                var r = readKnownRating(mov.id);
                if (r) {
                    renderInside(mov, render, r);
                    // Не прерываем таймер сразу, чтобы подхватить, если Лампы перерисует экран
                }
                if (attempts > 40) clearInterval(timer); // Ждем максимум 20 секунд
            }, 500);
        }
    });

    // ===== 6. ЗАПУСК =====
    if (window.appready) {
        patchCard();
    } else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') {
                patchCard();
                setTimeout(function() {
                    $('.card').each(function() {
                        var inst = $(this).data('card') || this.card;
                        if (inst && inst.data) {
                            this.card_data = inst.data;
                        }
                    });
                }, 1000);
            }
        });
    }

    // ===== 7. ИНТЕРВАЛ ДЛЯ ПОСТЕРОВ =====
    setInterval(function () {
        $('.card').each(function () {
            var cardEl = $(this);
            var view = cardEl.find('.card__view');
            var data = this.card_data || cardEl.data('item') || cardEl.data('card');
            if (!data || !data.id) return;
            var known = readKnownRating(data.id);
            if (known) {
                showBadge(view, known);
            } else if (!view.find('.imdb-poster-badge').length) {
                enqueue(data, view, cardEl);
            }
        });
    }, 800);
})();
