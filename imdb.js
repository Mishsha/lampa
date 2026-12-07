(function () {
    'use strict';

    if (window.imdb_search_patch_loaded) return;
    window.imdb_search_patch_loaded = true;

    // 1. Стили
    var style = document.createElement('style');
    style.textContent = '.imdb-poster-badge{position:absolute;right:0.4em;bottom:0.4em;background:rgba(0,0,0,0.85);color:#f5c518;font-weight:bold;font-size:0.75em;padding:0.15em 0.45em;border-radius:0.3em;z-index:999;pointer-events:none;line-height:1.2}';
    document.head.appendChild(style);

    var inProgress = {};
    var memoryCache = {};

    function showBadge(view, rating) {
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

    // 2. Обработка одной карточки (поиск по названию)
    function processCardByTitle(title, view) {
        if (!title || title.length < 2) return;
        if (inProgress[title]) return;
        inProgress[title] = true;

        var omdbKey = Lampa.Storage.get('ratings_omdb_key', '');
        if (!omdbKey) return;

        // Ищем в TMDB по названию (в фильмах и сериалах)
        var url = buildTmdbUrl('search/multi', 'query=' + encodeURIComponent(title) + '&language=ru');
        
        getJson(url, function (res) {
            if (!res || !res.results || !res.results.length) return;
            var item = res.results[0]; // Берем первый результат
            var type = item.media_type === 'tv' ? 'tv' : 'movie';
            
            // Получаем imdb_id
            var extUrl = buildTmdbUrl(type + '/' + item.id + '/external_ids');
            getJson(extUrl, function (ext) {
                var imdbId = ext && ext.imdb_id;
                if (imdbId) {
                    // Идем в OMDb
                    getJson('https://www.omdbapi.com/?apikey=' + omdbKey + '&i=' + imdbId, function (omdbRes) {
                        if (omdbRes && omdbRes.imdbRating && omdbRes.imdbRating !== 'N/A') {
                            var rating = omdbRes.imdbRating;
                            showBadge(view, rating);
                            
                            // Находим ВСЕ карточки с этим названием на экране и ставим туда же
                            $('.card').each(function() {
                                var t = $(this).find('.card__title').text().trim();
                                if (t === title) showBadge($(this).find('.card__view'), rating);
                            });
                        }
                        delete inProgress[title];
                    }, function () { delete inProgress[title]; });
                } else {
                    delete inProgress[title];
                }
            }, function () { delete inProgress[title]; });
        }, function () { delete inProgress[title]; });
    }

    // 3. Сканируем экран на наличие карточек
    function scanScreen() {
        $('.card').each(function () {
            var card = $(this);
            var view = card.find('.card__view');
            if (!view.length || view.find('.imdb-poster-badge').length) return;

            // Берем название прямо из верстки Лампы
            var title = card.find('.card__title').text().trim();
            if (!title) {
                // Если класса нет, ищем просто текстовый блок
                title = card.find('div').eq(0).text().trim(); 
            }
            
            if (title) processCardByTitle(title, view);
        });
    }

    // 4. Запуск
    if (window.appready) {
        setInterval(scanScreen, 1000);
    } else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') setInterval(scanScreen, 1000);
        });
    }
})();
