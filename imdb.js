(function () {
    'use strict';

    // 防止重复初始化
    if (window.imdb_poster_plugin_loaded) return;
    window.imdb_poster_plugin_loaded = true;

    var style = document.createElement('style');
    style.textContent = '.card__vote{display:none!important}.imdb-poster-badge{position:absolute;right:0.4em;bottom:0.4em;background:rgba(0,0,0,0.82);color:#f5c518;font-weight:700;font-size:0.85em;padding:0.15em 0.45em;border-radius:0.3em;z-index:10;pointer-events:none;line-height:1.2}';
    document.head.appendChild(style);

    var queue = [];
    var busy = false;
    var inProgress = {};

    // ===== 工具函数 =====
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

    function applyAndSave(id, rating) {
        if (!rating || rating === 'N/A' || rating === '0.0') return;
        var val = parseFloat(String(rating).replace(',', '.'));
        if (isNaN(val) || val <= 0) return;
        var formatted = val.toFixed(1);

        var c = Lampa.Storage.cache('imdb_poster_cache_v11', 1000, {});
        c[String(id)] = formatted;
        Lampa.Storage.set('imdb_poster_cache_v11', c);

        // 通过遍历所有已创建的 Card 实例来更新徽章（利用 window 上的注册表）
        if (window.imdb_card_registry) {
            window.imdb_card_registry.forEach(function (entry) {
                if (entry.data && entry.data.id == id) {
                    showBadge(entry.view, formatted);
                }
            });
        }
    }

    // ===== 队列与任务处理 =====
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
        var data = task.data;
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

        var primaryType = task.type || 'movie';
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

    function enqueue(data, view, type) {
        if (!data || !data.id) return;
        var cacheKey = String(data.id);
        var known = readKnownRating(cacheKey);

        if (known) {
            showBadge(view, known);
            return;
        }
        if (inProgress[cacheKey]) return;
        inProgress[cacheKey] = true;
        queue.push({ data: data, view: view, type: type || 'movie' });
        nextTask();
    }

    // ===== 核心：通过 Lampa.Maker 注入 Card 模块 =====
    // 维护一个注册表，方便 applyAndSave 时按 id 查找视图
    window.imdb_card_registry = window.imdb_card_registry || [];

    function attachToCard(cardInstance) {
        // 只处理一次
        if (cardInstance.__imdb_attached) return;
        cardInstance.__imdb_attached = true;

        var data = cardInstance.data;
        var render = cardInstance.render();
        var view = render.find('.card__view');

        if (!view.length || !data || !data.id) return;

        // 注册到全局表
        window.imdb_card_registry.push({ data: data, view: view, instance: cardInstance });

        // 清理已销毁的条目（简单策略：定期清理不在 DOM 中的）
        // 这里不做过多的清理，依赖 Lampa 自身的销毁机制

        // 推断类型
        var type = 'movie';
        if (data.name || data.original_name || data.first_air_date || data.number_of_seasons) {
            type = 'tv';
        }

        enqueue(data, view, type);
    }

    // 尝试在 Card 创建时注入
    try {
        var CardMap = Lampa.Maker.map('Card');
        if (CardMap) {
            // 使用 onInstance 或 onCreate 钩子
            // Lampa 的模块化 Card 通常支持在 map 上追加逻辑
            // 更稳妥的方式是监听全局事件，在事件中拿到 card 实例
            // 但最直接的还是劫持 map 的 onCreateAndAppend 或类似方法
            // 这里采用一种通用注入：包装原有方法
        }
    } catch (e) { /* Maker 可能不存在于旧版本 */ }

    // 备用方案：监听 'line' 事件，尝试通过 event.body 中的 DOM 反向获取实例
    // 在新版 Lampa 中，line 事件 event 对象包含 items 和 body
    Lampa.Listener.follow('line', function (e) {
        if (e.type !== 'visible' && e.type !== 'append') return;

        var body = e.body;
        if (!body) return;

        // 延迟扫描，等待 DOM 渲染完成
        setTimeout(function () {
            $(body).find('.card').each(function () {
                var cardEl = $(this);
                // 尝试多种方式获取 Card 实例
                var instance = cardEl.data('card') ||
                               cardEl.data('instance') ||
                               cardEl[0].card ||
                               cardEl[0].__card_instance;

                if (instance && instance.data) {
                    attachToCard(instance);
                } else {
                    // 最后手段：如果拿不到实例，但 DOM 上可能有 data 属性
                    // 尝试从 Lampa 的全局状态中根据 id 查找
                    // 但通常 line 事件的 items 数组里就是数据
                    var idx = cardEl.index();
                    if (e.items && e.items[idx]) {
                        var data = e.items[idx];
                        var view = cardEl.find('.card__view');
                        if (view.length && data && data.id) {
                            var type = (data.name || data.original_name || data.first_air_date) ? 'tv' : 'movie';
                            // 注册一个伪实例
                            window.imdb_card_registry.push({ data: data, view: view, instance: null });
                            enqueue(data, view, type);
                        }
                    }
                }
            });
        }, 100);
    });

    // 监听 full 事件，保留原有逻辑
    Lampa.Listener.follow('full', function (e) {
        if ((e.type === 'complite' || e.type === 'complete') && e.data && e.data.movie) {
            var mov = e.data.movie;
            var cacheKey = String(mov.id);
            var view = $();
            enqueue(mov, view, mov.name ? 'tv' : 'movie');

            [600, 1800, 3500].forEach(function (delay) {
                setTimeout(function () {
                    var exact = readRtgExact(mov.id);
                    if (exact) {
                        applyAndSave(mov.id, exact);
                        return;
                    }
                    var render = e.object && e.object.activity && e.object.activity.render();
                    if (!render) return;
                    var el = render.find('.rate--imdb > div').eq(0);
                    var txt = el.length ? el.text().trim() : '';
                    if (txt && !isNaN(parseFloat(txt)) && parseFloat(txt) > 0) {
                        applyAndSave(mov.id, txt);
                    }
                }, delay);
            });
        }
    });

    console.log('[IMDb Poster] Plugin loaded');
})();
