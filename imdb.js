(function () {
    'use strict';

    if (window.imdb_safe_loader_v10) return;
    window.imdb_safe_loader_v10 = true;

    // ===== 1. СТИЛИ =====
    var style = document.createElement('style');
    style.textContent = `
        .card__vote { display: none !important; }
        .card__rating { display: none !important; }
        .rate--tmdb, .rate--lampa, .rate--kp, .rate--imdb { display: none !important; }
        .torrent-item__rating, .online-item__rating, .full-start__rating, .full-start__stats .rating, .full-start__info-left .rating, .full-start__rate { display: none !important; }

        .imdb-poster-badge {
            position: absolute; right: 0.4em; bottom: 0.4em;
            background: rgba(0,0,0,0.85); color: #f5c518;
            font-weight: 700; font-size: 0.85em;
            padding: 0.15em 0.45em; border-radius: 0.3em;
            z-index: 10; pointer-events: none; line-height: 1.2;
        }
        .imdb-custom-inside {
            display: inline-flex; align-items: center;
            background: rgba(245, 197, 24, 0.15); border: 1px solid rgba(245, 197, 24, 0.4);
            color: #f5c518; padding: 4px 10px; border-radius: 6px;
            font-weight: bold; font-size: 0.95em; margin-right: 10px; vertical-align: middle;
        }
        .imdb-custom-inside svg { width: 16px; height: 16px; margin-right: 5px; fill: #f5c518; }
    `;
    document.head.appendChild(style);

    var queue = [];
    var busy = false;
    var inProgress = {};

    // ===== 2. БАЗОВЫЕ ФУНКЦИИ =====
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
        if (typeof res === 'string') { try { return JSON.parse(res); } catch (e) { return null; } }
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
        if (base.indexOf('api_key=') === -1) { base += sep + 'api_key=' + Lampa.TMDB.key(); sep = '&'; }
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

        var openRender = $('.full-start').last();
        if (openRender.length) injectInside(openRender, formatted);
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
            if (c[String(id)] !== exact) { c[String(id)] = exact; Lampa.Storage.set('imdb_poster_cache_v11', c); }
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
            if (data) ok(data); else if (err) err();
        }, function () { if (err) err(); });
    }

    function nextTask() {
        if (busy || !queue.length) return;
        busy = true;
        var task = queue.shift();
        processTask(task, function () {
            setTimeout(function () { busy = false; nextTask(); }, 200);
        });
    }

    function processTask(task, done) {
        var data = findFullData(task.data);
        var view = task.view;
        var cacheKey = String(data.id);
        
        var key = Lampa.Storage.get('imdb_omdb_key', ''); 

        var known = readKnownRating(cacheKey);
        if (known) { showBadge(view, known); delete inProgress[cacheKey]; return done(); }
        if (!key) { delete inProgress[cacheKey]; return done(); }

        var primaryType = task.type || detectType(data, null);
        var secondaryType = primaryType === 'tv' ? 'movie' : 'tv';
        var host = 'www.' + 'omdbapi' + '.com';

        function finish() { delete inProgress[cacheKey]; done(); }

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
            queryOmdbById(savedImdb, function (rating) { applyAndSave(data.id, rating); finish(); }, function () {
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

        if (known) { showBadge(view, known); return; }
        if (inProgress[cacheKey]) return;
        inProgress[cacheKey] = true;
        queue.push({ data: data, view: view, type: detectType(data, cardEl) });
        nextTask();
    }

    // ===== 3. БЕЗОПАСНАЯ ЗАГРУЗКА LISTENER-EXTENSIONS =====
    function loadListenerExtensions(callback) {
        if (window.lampa_listener_extensions) { callback(); return; }
        var script = document.createElement('script');
        script.src = 'https://levende.github.io/lampa-plugins/listener-extensions.js';
        script.onload = function () {
            var tries = 0;
            var timer = setInterval(function () {
                tries++;
                if (window.lampa_listener_extensions || tries > 30) {
                    clearInterval(timer);
                    callback();
                }
            }, 100);
        };
        script.onerror = function () { setTimeout(callback, 1000); };
        document.head.appendChild(script);
    }

    // ===== 4. ПОДПИСКИ =====
    function subscribeToEvents() {
        Lampa.Listener.follow('card', function (e) {
            if (e.type !== 'build' || !e.object) return;
            var card = e.object;
            if (!card.data || !card.data.id) return;
            var view = card.render().find('.card__view');
            if (view.length) enqueue(card.data, view, card.render());
        });

        Lampa.Listener.follow('line', function (e) {
            if (!e.body) return;
            setTimeout(function() {
                $(e.body).find('.card').each(function() {
                    var cardEl = $(this);
                    var inst = cardEl.data('card') || this.card;
                    if (inst && inst.data && inst.data.id) {
                        var v = cardEl.find('.card__view');
                        if (v.length) enqueue(inst.data, v, cardEl);
                    }
                });
            }, 100);
        });
    }

    // ===== 5. ВСТАВКА ВНУТРИ КАРТОЧКИ =====
    function injectInside(render, rating) {
        if (!rating) return;
        var target = render.find('.full-start__pg, .full-start__status, .full-start__tags').first();
        if (!target.length) target = render.find('.full-start__title').first();
        if (!target.length) return;
        if (render.find('.imdb-custom-inside').length) {
            render.find('.imdb-custom-inside .value').text(rating);
            return;
        }
        var html = `<div class="imdb-custom-inside">
            <svg viewBox="0 0 24 24"><path d="M14.16 8.65v6.7h-1.7v-6.7h1.7zM5.94 8.65h-1.8v6.7h3.2v-1.65H5.94v-5.05zm10.49 0h-1.44v6.7h1.44v-6.7zm-5.2 0h-1.35l-1.12 3.82-1.1-3.82H6.3l1.56 5.06v1.64h1.7V13.7l1.67-5.05zM18.28 8.65h-1.74v6.7h1.74c1.12 0 1.8-.7 1.8-1.72v-3.26c0-1.02-.68-1.72-1.8-1.72zm.1 4.98h-.14v-3.33h.14c.2 0 .3.13.3.38v2.57c0 .25-.1.38-.3.38z"/></svg>
            IMDb <span class="value" style="margin-left: 4px;">${rating}</span>
        </div>`;
        target.before(html);
    }

    // ===== 6. ОТКРЫТИЕ КАРТОЧКИ =====
    Lampa.Listener.follow('full', function (e) {
        if ((e.type === 'complite' || e.type === 'complete') && e.data && e.data.movie) {
            var mov = e.data.movie;
            var render = e.object && e.object.activity && e.object.activity.render();
            if (!render) return;
            var known = readKnownRating(mov.id);
            if (known) {
                injectInside(render, known);
            } else {
                enqueue(mov, $(), null);
                var attempts = 0;
                var timer = setInterval(function() {
                    attempts++;
                    var r = readKnownRating(mov.id);
                    if (r) { clearInterval(timer); injectInside(render, r); }
                    else if (attempts > 30) { clearInterval(timer); }
                }, 500);
            }
        }
    });

    // ===== 7. ЖЕЛЕЗОБЕТОННЫЙ ИНТЕРВАЛ =====
    setInterval(function () {
        $('.card').each(function () {
            var cardEl = $(this);
            var view = cardEl.find('.card__view');
            var inst = cardEl.data('card') || this.card;
            var data = (inst && inst.data) || this.card_data || cardEl.data('item');
            
            if (!data || !data.id) return;
            var known = readKnownRating(data.id);
            if (known) {
                showBadge(view, known);
            } else if (!view.find('.imdb-poster-badge').length) {
                enqueue(data, view, cardEl);
            }
        });
    }, 800);

    // ===== 8. ОФИЦИАЛЬНЫЕ НАСТРОЙКИ LAMPA =====
    function addSettings() {
        if (!Lampa.SettingsApi) return;

        Lampa.SettingsApi.addComponent({
            component: 'imdb_omdb_settings',
            name: 'IMDb Рейтинги',
            icon: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M14.16 8.65v6.7h-1.7v-6.7h1.7zM5.94 8.65h-1.8v6.7h3.2v-1.65H5.94v-5.05zm10.49 0h-1.44v6.7h1.44v-6.7zm-5.2 0h-1.35l-1.12 3.82-1.1-3.82H6.3l1.56 5.06v1.64h1.7V13.7l1.67-5.05zM18.28 8.65h-1.74v6.7h1.74c1.12 0 1.8-.7 1.8-1.72v-3.26c0-1.02-.68-1.72-1.8-1.72zm.1 4.98h-.14v-3.33h.14c.2 0 .3.13.3.38v2.57c0 .25-.1.38-.3.38z"/></svg>'
        });

        Lampa.SettingsApi.addParam({
            component: 'imdb_omdb_settings',
            param: {
                name: 'imdb_omdb_key',
                type: 'input',
                values: '',
                default: ''
            },
            field: {
                name: 'API-ключ OMDb',
                description: 'Введите ваш ключ с omdbapi.com'
            },
            onChange: function () {
                Lampa.Storage.set('imdb_poster_cache_v11', {});
                Lampa.Noty.show('Ключ сохранен. Кэш рейтингов очищен.');
                
                setTimeout(function() {
                    $('.card').each(function () {
                        var cardEl = $(this);
                        var inst = cardEl.data('card') || this.card;
                        if (inst && inst.data) {
                            var v = cardEl.find('.card__view');
                            if (v.length) enqueue(inst.data, v, cardEl);
                        }
                    });
                }, 500);
            }
        });
    }

    // ===== 9. ЗАПУСК ВСЕГО =====
    function start() {
        loadListenerExtensions(subscribeToEvents);
        addSettings();
        
        setTimeout(function() {
            $('.card').each(function() {
                var cardEl = $(this);
                var inst = cardEl.data('card') || this.card;
                if (inst && inst.data) {
                    var v = inst.render().find('.card__view');
                    if (v.length) enqueue(inst.data, v, inst.render());
                }
            });
        }, 2000);
    }

    if (window.appready) {
        start();
    } else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') start();
        });
    }

    // ===== 10. ПОДМЕНА ДАННЫХ В ОБЪЕКТЕ (ПЕРЕД ОТКРЫТИЕМ ТОРРЕНТОВ) =====
    // Перехватываем клики по кнопкам торрентов и онлайн
    $(document).on('click', '.full-start__button, .full-start__action', function() {
        var activity = Lampa.Activity.active();
        if (activity && activity.movie && activity.movie.id) {
            var rating = readKnownRating(activity.movie.id);
            if (rating) {
                // Подменяем рейтинг прямо в объекте фильма, который передается в плеер
                activity.movie.vote_average = parseFloat(rating);
                activity.movie.imdb_rating = parseFloat(rating);
            }
        }
    });

    // Дополнительно: следим за открытием компонентов
    Lampa.Listener.follow('activity', function(e) {
        if (e.type === 'start' && (e.component === 'torrents' || e.component === 'online')) {
            var activity = Lampa.Activity.active();
            if (activity && activity.movie && activity.movie.id) {
                var rating = readKnownRating(activity.movie.id);
                if (rating) {
                    // Обновляем объект фильма
                    activity.movie.vote_average = parseFloat(rating);
                    activity.movie.imdb_rating = parseFloat(rating);
                    
                    // Принудительно ищем элементы на странице и меняем текст
                    setTimeout(function() {
                        $('.full-start__info-left, .full-start__sidebar').find('*').each(function() {
                            var $el = $(this);
                            var text = $el.text().trim();
                            if (text.match(/^[0-9.,]+$/) && (parseFloat(text) === parseFloat(activity.movie.vote_average) || text === '7.2')) {
                                $el.text(rating);
                            }
                        });
                    }, 500);
                }
            }
        }
    });

})();
