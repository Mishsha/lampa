(function () {
    'use strict';

    // Защита от дублей
    if (window.imdb_direct_patch_loaded) return;
    window.imdb_direct_patch_loaded = true;

    // ===== 1. Стили =====
    var style = document.createElement('style');
    style.textContent = '.imdb-poster-badge{position:absolute;right:0.4em;bottom:0.4em;background:rgba(0,0,0,0.85);color:#f5c518;font-weight:bold;font-size:0.75em;padding:0.15em 0.45em;border-radius:0.3em;z-index:999;pointer-events:none;line-height:1.2}';
    document.head.appendChild(style);

    var queue = [];
    var busy = false;
    var inProgress = {};
    var memoryCache = {}; // Быстрый кэш в памяти

    // ===== 2. Вспомогательные функции =====
    function showBadge(view, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0' || !view || !view.length) return;
        // Убираем старый бейдж, если есть
        view.find('.imdb-poster-badge').remove();
        view.append('<div class="imdb-poster-badge">IMDb ' + rating + '</div>');
    }

    function getJson(url, ok, err) {
        var net = new Lampa.Reguest();
        net.silent(url, function (raw) {
            var data = typeof raw === 'string' ? JSON.parse(raw) : raw;
            if (data) ok(data); else if (err) err();
        }, function () { if (err) err(); });
    }

    function buildTmdbUrl(path, extra) {
        var base = Lampa.TMDB.api(path);
        var sep = base.indexOf('?') !== -1 ? '&' : '?';
        if (base.indexOf('api_key=') === -1) {
            base += sep + 'api_key=' + Lampa.TMDB.key();
            sep = '&';
        }
        if (extra) base += sep + extra;
        return base;
    }

    // ===== 3. Основная логика запроса OMDb =====
    function processCard(cardInstance) {
        var data = cardInstance.data;
        if (!data || !data.id) return;

        var cacheKey = String(data.id);
        var view = cardInstance.render().find('.card__view');
        if (!view.length) return;

        // Если уже есть в памяти
        if (memoryCache[cacheKey]) {
            showBadge(view, memoryCache[cacheKey]);
            return;
        }

        // Если в процессе или в очереди — пропускаем
        if (inProgress[cacheKey]) return;
        inProgress[cacheKey] = true;

        var key = Lampa.Storage.get('ratings_omdb_key', '');
        if (!key) {
            delete inProgress[cacheKey];
            return;
        }

        var isTv = !!(data.name || data.original_name || data.first_air_date);
        var primaryType = isTv ? 'tv' : 'movie';
        var secondaryType = isTv ? 'movie' : 'tv';

        function tryType(type, onFail) {
            var url1 = buildTmdbUrl(type + '/' + data.id + '/external_ids');
            var url2 = buildTmdbUrl(type + '/' + data.id, 'append_to_response=external_ids');

            getJson(url1, function (res) {
                var imdbId = res && res.imdb_id;
                if (!imdbId) {
                    // Пробуем второй вариант запроса
                    getJson(url2, function (res2) {
                        var imdbId2 = res2 && (res2.imdb_id || (res2.external_ids && res2.external_ids.imdb_id));
                        if (imdbId2) queryOmdb(imdbId2); else onFail();
                    }, onFail);
                } else {
                    queryOmdb(imdbId);
                }
            }, function () {
                getJson(url2, function (res2) {
                    var imdbId2 = res2 && (res2.imdb_id || (res2.external_ids && res2.external_ids.imdb_id));
                    if (imdbId2) queryOmdb(imdbId2); else onFail();
                }, onFail);
            });

            function queryOmdb(imdbId) {
                getJson('https://www.omdbapi.com/?apikey=' + key + '&i=' + imdbId, function (res) {
                    if (res && res.imdbRating && res.imdbRating !== 'N/A') {
                        var rating = res.imdbRating;
                        memoryCache[cacheKey] = rating;
                        
                        // Сохраняем в кэш Lampa
                        var c = Lampa.Storage.cache('imdb_direct_cache', 2000, {});
                        c[cacheKey] = rating;
                        Lampa.Storage.set('imdb_direct_cache', c);

                        showBadge(view, rating);
                        delete inProgress[cacheKey];
                    } else {
                        onFail();
                    }
                }, onFail);
            }
        }

        // Запускаем поиск
        tryType(primaryType, function () {
            tryType(secondaryType, function () {
                delete inProgress[cacheKey];
            });
        });
    }

    // ===== 4. Перехват создания карточек =====
    // Lampa использует прототипное наследование. Мы перезаписываем метод build.
    function patchCard() {
        if (!Lampa.Card || !Lampa.Card.prototype) {
            console.warn('Lampa.Card not found, retrying in 1s...');
            setTimeout(patchCard, 1000);
            return;
        }

        var proto = Lampa.Card.prototype;
        var originalBuild = proto.build;

        if (originalBuild.__imdb_patched) return;
        originalBuild.__imdb_patched = true;

        proto.build = function () {
            // Вызываем оригинальный метод
            var result = originalBuild.apply(this, arguments);
            
            // Отправляем в обработку
            try {
                processCard(this);
            } catch (e) {
                console.error('IMDb poster error:', e);
            }
            return result;
        };
        console.log('IMDb Poster Patch: Successfully hooked Lampa.Card');
    }

    // ===== 5. Запуск =====
    // Ждем, пока Lampa полностью загрузится
    if (window.appready) {
        patchCard();
    } else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') {
                // Небольшая задержка, чтобы Lampa успела создать свои объекты
                setTimeout(patchCard, 500); 
            }
        });
    }

    // ===== 6. Обработка уже отрисованных карточек (страховка) =====
    // Если патч применился позже, чем отрисовались первые карточки
    setTimeout(function () {
        $('.card').each(function () {
            var inst = $(this).data('card') || this.card;
            if (inst && inst.data) {
                processCard(inst);
            }
        });
    }, 3000);

})();
