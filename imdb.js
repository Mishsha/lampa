(function () {
    'use strict';

    if (window.imdb_clean_replace_loaded) return;
    window.imdb_clean_replace_loaded = true;

    // ===== 1. Стили =====
    var style = document.createElement('style');
    style.textContent = `
        /* Скрываем стандартный рейтинг на постерах, чтобы не было наложений */
        .card__vote { display: none !important; }
        
        /* Стиль для нашего бейджа на постере */
        .imdb-poster-badge {
            position: absolute;
            right: 0.4em;
            bottom: 0.4em;
            background: rgba(0,0,0,0.85);
            color: #f5c518;
            font-weight: bold;
            font-size: 0.75em;
            padding: 0.15em 0.45em;
            border-radius: 0.3em;
            z-index: 10;
            pointer-events: none;
            line-height: 1.2;
        }
        
        /* Скрываем стандартный блок TMDB внутри карточки */
        .rate--tmdb { display: none !important; }
    `;
    document.head.appendChild(style);

    var inProgress = {};
    var memoryCache = {};

    // ===== 2. Вспомогательные функции =====
    function showPosterBadge(view, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0' || !view || !view.length) return;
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

    // ===== 3. Запрос в OMDb =====
    function fetchRating(id, isTv, onSuccess, onFail) {
        var cacheKey = String(id);
        if (memoryCache[cacheKey]) return onSuccess(memoryCache[cacheKey]);

        var key = Lampa.Storage.get('ratings_omdb_key', '');
        if (!key) return onFail();

        var primaryType = isTv ? 'tv' : 'movie';
        var secondaryType = isTv ? 'movie' : 'tv';

        function queryOmdb(imdbId) {
            getJson('https://www.omdbapi.com/?apikey=' + key + '&i=' + imdbId, function (res) {
                if (res && res.imdbRating && res.imdbRating !== 'N/A') {
                    memoryCache[cacheKey] = res.imdbRating;
                    // Сохраняем в глобальный кэш Lampa
                    var c = Lampa.Storage.cache('imdb_clean_cache', 2000, {});
                    c[cacheKey] = res.imdbRating;
                    Lampa.Storage.set('imdb_clean_cache', c);
                    onSuccess(res.imdbRating);
                } else onFail();
            }, onFail);
        }

        function tryType(type, next) {
            var u1 = buildTmdbUrl(type + '/' + id + '/external_ids');
            var u2 = buildTmdbUrl(type + '/' + id, 'append_to_response=external_ids');
            
            getJson(u1, function (res) {
                var imdbId = res && res.imdb_id;
                if (imdbId) queryOmdb(imdbId);
                else {
                    getJson(u2, function (res2) {
                        var imdbId2 = res2 && (res2.imdb_id || (res2.external_ids && res2.external_ids.imdb_id));
                        if (imdbId2) queryOmdb(imdbId2); else next();
                    }, next);
                }
            }, function () {
                getJson(u2, function (res2) {
                    var imdbId2 = res2 && (res2.imdb_id || (res2.external_ids && res2.external_ids.imdb_id));
                    if (imdbId2) queryOmdb(imdbId2); else next();
                }, next);
            });
        }

        tryType(primaryType, function () {
            tryType(secondaryType, onFail);
        });
    }

    // ===== 4. Обработка постера в каталоге =====
    function processPoster(cardInstance) {
        var data = cardInstance.data;
        if (!data || !data.id) return;
        
        var view = cardInstance.render().find('.card__view');
        if (!view.length) return;

        var cacheKey = String(data.id);
        
        // Если уже в кэше — рисуем сразу
        var stored = Lampa.Storage.cache('imdb_clean_cache', 2000, {})[cacheKey];
        if (stored) {
            showPosterBadge(view, stored);
            return;
        }

        if (inProgress[cacheKey]) return;
        inProgress[cacheKey] = true;

        var isTv = !!(data.name || data.original_name || data.first_air_date);
        
        fetchRating(data.id, isTv, function (rating) {
            showPosterBadge(view, rating);
            delete inProgress[cacheKey];
        }, function () {
            delete inProgress[cacheKey];
        });
    }

    // ===== 5. Обработка ВНУТРИ карточки (при открытии) =====
    Lampa.Listener.follow('full', function (e) {
        if (e.type !== 'complite' && e.type !== 'complete') return;
        
        var movie = e.data.movie;
        if (!movie || !movie.id) return;

        var render = e.object.activity.render();
        
        var cacheKey = String(movie.id);
        var cached = Lampa.Storage.cache('imdb_clean_cache', 2000, {})[cacheKey];
        
        // Функция для отрисовки блока внутри карточки
        function renderInCard(rating) {
            if (!rating) return;
            var isTv = !!(movie.name || movie.original_name || movie.first_air_date);
            
            // Ищем блок рейтингов
            var rateBox = render.find('.full-start__rate');
            if (!rateBox.length) return;

            // Проверяем, нет ли уже нашего блока
            if (rateBox.find('.rate--imdb-custom').length) {
                rateBox.find('.rate--imdb-custom span').text(rating);
                return;
            }

            // Создаем свою копию блока IMDb
            var imdbHtml = '<div class="rate--imdb rate--imdb-custom">' +
                '<span class="rate--imdb__title">IMDb</span>' +
                '<span class="rate--imdb__value">' + rating + '</span>' +
                '</div>';
            
            // Вставляем перед скрытым TMDB (или просто в начало)
            rateBox.prepend(imdbHtml);
        }

        if (cached) {
            renderInCard(cached);
        } else {
            var isTv = !!(movie.name || movie.original_name || movie.first_air_date);
            fetchRating(movie.id, isTv, function(rating) {
                renderInCard(rating);
            }, function() {});
        }
    });

    // ===== 6. Патч карточек (постеры в каталоге) =====
    function patchCard() {
        if (!Lampa.Card || !Lampa.Card.prototype) {
            setTimeout(patchCard, 500);
            return;
        }
        var proto = Lampa.Card.prototype;
        var originalBuild = proto.build;
        if (originalBuild.__imdb_patched) return;
        originalBuild.__imdb_patched = true;

        proto.build = function () {
            var result = originalBuild.apply(this, arguments);
            try { processPoster(this); } catch (err) {}
            return result;
        };
    }

    // ===== 7. Запуск =====
    if (window.appready) {
        patchCard();
    } else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') setTimeout(patchCard, 500);
        });
    }

    // Страховка для уже отрисованных карточек
    setTimeout(function () {
        $('.card').each(function () {
            var inst = $(this).data('card') || this.card;
            if (inst && inst.data) processPoster(inst);
        });
    }, 3000);

})();
