(function () {
    'use strict';

    // Защита от повторной загрузки
    if (window.imdb_poster_omdb_loaded) return;
    window.imdb_poster_omdb_loaded = true;

    // ===== Стили =====
    var style = document.createElement('style');
    style.textContent = `
        .card__vote { display: none !important; }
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
    `;
    document.head.appendChild(style);

    // ===== Утилиты =====
    function getOmdbKey() {
        // Ключ OMDb вы сохраняете в настройках Lampa
        return Lampa.Storage.get('ratings_omdb_key', '');
    }

    function getCachedRating(id) {
        var cache = Lampa.Storage.cache('imdb_poster_omdb_v1', 2000, {});
        return cache[String(id)] || null;
    }

    function setCachedRating(id, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0') return;
        var cache = Lampa.Storage.cache('imdb_poster_omdb_v1', 2000, {});
        cache[String(id)] = rating;
        Lampa.Storage.set('imdb_poster_omdb_v1', cache);
    }

    function parseJson(res) {
        if (typeof res === 'string') {
            try { return JSON.parse(res); } catch (e) { return null; }
        }
        return res;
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

    function showBadge(cardInstance, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0') return;
        var view = cardInstance.render().find('.card__view');
        if (!view.length) return;
        var existing = view.find('.imdb-poster-badge');
        if (existing.length) {
            if (existing.text() !== 'IMDb ' + rating) existing.text('IMDb ' + rating);
        } else {
            view.append('<div class="imdb-poster-badge">IMDb ' + rating + '</div>');
        }
    }

    // ===== Очередь запросов =====
    var queue = [];
    var busy = false;
    var inProgress = {};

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
        var card = task.card;
        var data = card.data;
        if (!data || !data.id) return done();

        var cacheKey = String(data.id);
        var omdbKey = getOmdbKey();

        // 1. Если рейтинг уже в кэше — сразу рисуем
        var cached = getCachedRating(cacheKey);
        if (cached) {
            showBadge(card, cached);
            delete inProgress[cacheKey];
            return done();
        }

        // 2. Без ключа OMDb ничего не делаем
        if (!omdbKey) {
            delete inProgress[cacheKey];
            return done();
        }

        // 3. Определяем тип
        var isTv = !!(data.name || data.original_name || data.first_air_date || data.number_of_seasons);
        var primaryType = isTv ? 'tv' : 'movie';
        var secondaryType = isTv ? 'movie' : 'tv';

        function finish() {
            delete inProgress[cacheKey];
            done();
        }

        function queryOmdb(imdbId, onSuccess, onFail) {
            if (!imdbId) return onFail();
            var url = 'https://www.omdbapi.com/?apikey=' + encodeURIComponent(omdbKey) + '&i=' + encodeURIComponent(imdbId);
            getJson(url, function (res) {
                if (res && res.imdbRating && res.imdbRating !== 'N/A') {
                    onSuccess(res.imdbRating);
                } else {
                    onFail();
                }
            }, onFail);
        }

        function tryType(type, onFail) {
            // Сначала пробуем external_ids
            var url1 = buildTmdbUrl(type + '/' + data.id + '/external_ids');
            getJson(url1, function (res) {
                var imdbId = res && res.imdb_id;
                if (imdbId) {
                    queryOmdb(imdbId, function (rating) {
                        setCachedRating(cacheKey, rating);
                        showBadge(card, rating);
                        finish();
                    }, onFail);
                } else {
                    // Если нет — пробуем через append_to_response
                    var url2 = buildTmdbUrl(type + '/' + data.id, 'append_to_response=external_ids');
                    getJson(url2, function (res2) {
                        var imdbId2 = res2 && (res2.imdb_id || (res2.external_ids && res2.external_ids.imdb_id));
                        if (imdbId2) {
                            queryOmdb(imdbId2, function (rating) {
                                setCachedRating(cacheKey, rating);
                                showBadge(card, rating);
                                finish();
                            }, onFail);
                        } else {
                            onFail();
                        }
                    }, onFail);
                }
            }, function () {
                // При ошибке первого запроса — сразу пробуем append_to_response
                var url2 = buildTmdbUrl(type + '/' + data.id, 'append_to_response=external_ids');
                getJson(url2, function (res2) {
                    var imdbId2 = res2 && (res2.imdb_id || (res2.external_ids && res2.external_ids.imdb_id));
                    if (imdbId2) {
                        queryOmdb(imdbId2, function (rating) {
                            setCachedRating(cacheKey, rating);
                            showBadge(card, rating);
                            finish();
                        }, onFail);
                    } else {
                        onFail();
                    }
                }, onFail);
            });
        }

        // Пробуем сначала основной тип, потом запасной
        tryType(primaryType, function () {
            tryType(secondaryType, finish);
        });
    }

    function enqueue(card) {
        var data = card.data;
        if (!data || !data.id) return;

        var cacheKey = String(data.id);

        // Уже есть в кэше — рисуем сразу без очереди
        var cached = getCachedRating(cacheKey);
        if (cached) {
            showBadge(card, cached);
            return;
        }

        if (inProgress[cacheKey]) return;
        inProgress[cacheKey] = true;
        queue.push({ card: card });
        nextTask();
    }

    // ===== Перехват создания карточек =====
    // Патчим Lampa.Card.prototype.build, чтобы после отрисовки карточки
    // получить её экземпляр с данными и DOM.
    function patchCardBuild() {
        if (!Lampa.Card || !Lampa.Card.prototype) return;

        var originalBuild = Lampa.Card.prototype.build;

        // Если уже пропатчено — не трогаем
        if (originalBuild.__imdb_patched) return;
        originalBuild.__imdb_patched = true;

        Lampa.Card.prototype.build = function () {
            // Вызываем оригинальный build
            var result = originalBuild.apply(this, arguments);

            // После того как карточка построена — отправляем в очередь
            // this — это экземпляр Card, у него есть this.data и this.render()
            try {
                if (this.data && this.data.id) {
                    enqueue(this);
                }
            } catch (e) {
                // Игнорируем ошибки отдельных карточек
            }

            return result;
        };
    }

    // ===== Инициализация =====
    if (window.appready) {
        // Приложение уже готово
        patchCardBuild();
        // На случай если карточки уже отрисованы до патча (маловероятно)
        setTimeout(function () {
            $('.card').each(function () {
                var instance = $(this).data('card') || this.card;
                if (instance && instance.data) enqueue(instance);
            });
        }, 500);
    } else {
        // Ждём готовности приложения
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') {
                patchCardBuild();
                setTimeout(function () {
                    $('.card').each(function () {
                        var instance = $(this).data('card') || this.card;
                        if (instance && instance.data) enqueue(instance);
                    });
                }, 1000);
            }
        });
    }

    // Дополнительно: если пользователь открыл карточку и вернулся,
    // можно попробовать найти в кэше рейтинг для уже существующих карточек
    Lampa.Listener.follow('activity', function (e) {
        if (e.type === 'start') {
            setTimeout(function () {
                $('.card').each(function () {
                    var instance = $(this).data('card') || this.card;
                    if (!instance || !instance.data || !instance.data.id) return;
                    var cached = getCachedRating(instance.data.id);
                    if (cached) showBadge(instance, cached);
                });
            }, 300);
        }
    });

    console.log('[IMDb OMDb Poster] Plugin loaded');
})();
