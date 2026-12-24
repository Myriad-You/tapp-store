var Storage = require('./storage.js');
var UpgradeEngine = require('./upgrade.js');
var PlatformGuides = require('./platform.js');

// Myriad Config Generator — 生产 compose / .env / Nginx
//
// 部署方式（用户可选）：
// - 1Panel / 宝塔 / aaPanel：面板编排 + 上传现有 Nginx
// - 所有平台都以 Docker 主机上的固定 Compose / .env 文件为准。
// - Coolify / Dokploy / NPM：平台或 NPM 自带反代，不生成 Nginx
// - Caddy：生成 Caddyfile（自动 HTTPS）
// - 通用/CLI：标准 Linux 路径，docker compose 命令行部署

/** @typedef {'1panel'|'baota'|'aapanel'|'generic'|'portainer'|'dockge'|'coolify'|'dokploy'|'npm'|'caddy'} PanelId */

/** Host port published by proxy. High to avoid 80/8080 collisions on panel hosts. */
var DEFAULT_HTTP_PORT = 18080;

function readHttpPort(input) {
  var raw = input && input.value != null ? String(input.value).trim() : '';
  var port = parseInt(raw, 10);
  if (!isFinite(port)) return DEFAULT_HTTP_PORT;
  return port;
}

function isValidHttpPort(port) {
  return typeof port === 'number' && isFinite(port) && port >= 1 && port <= 65535 && port === Math.floor(port);
}

var PANEL_ID_SET = {
  '1panel': 1,
  baota: 1,
  aapanel: 1,
  generic: 1,
  portainer: 1,
  dockge: 1,
  coolify: 1,
  dokploy: 1,
  npm: 1,
  caddy: 1
};

function linuxNginxPaths() {
  return {
    siteRoot: function (d) { return '/var/www/' + d + '/html'; },
    accessLog: function (d) { return '/var/log/nginx/' + d + '.access.log'; },
    errorLog: function (d) { return '/var/log/nginx/' + d + '.error.log'; },
    acmeRoot: function (d) { return '/var/www/' + d + '/html'; },
    acmeComment: 'ACME (certbot webroot): local root BEFORE catch-all. Other /.well-known/* via proxy.',
    proxyIncludeRe: /^[ \t]*include\s+[^;\n]*\/proxy\/\*\.conf\s*;[ \t]*$/gm
  };
}

function baotaLikePaths() {
  return {
    siteRoot: function (d) { return '/www/wwwroot/' + d; },
    accessLog: function (d) { return '/www/wwwlogs/' + d + '.log'; },
    errorLog: function (d) { return '/www/wwwlogs/' + d + '.error.log'; },
    acmeRoot: function (d) { return '/www/wwwroot/' + d; },
    acmeComment: 'ACME (宝塔 / aaPanel SSL / certbot): webroot 在站点根 BEFORE catch-all. Other /.well-known/* via proxy.',
    proxyIncludeRe: /^[ \t]*include\s+[^;\n]*(?:\/proxy\/|\/extension\/)[^;\n]*\*\.conf\s*;[ \t]*$/gm
  };
}

/**
 * 各面板的路径与部署文案。Nginx 默认模板与 DEPLOY 说明由此生成。
 * @type {Record<PanelId, object>}
 */
var PANEL_PROFILES = {
  '1panel': {
    id: '1panel',
    label: '1Panel',
    siteRoot: function (d) { return '/www/sites/' + d + '/index'; },
    accessLog: function (d) { return '/www/sites/' + d + '/log/access.log main'; },
    errorLog: function (d) { return '/www/sites/' + d + '/log/error.log'; },
    acmeRoot: function (d) { return '/www/sites/' + d + '/index'; },
    acmeComment: 'ACME (1Panel/certbot): local root BEFORE catch-all. Other /.well-known/* via proxy.',
    envBadge: 'panel.1panel.envBadge',
    envCopyLabel: 'panel.1panel.envCopy',
    composeBadge: 'panel.1panel.composeBadge',
    wizardHint: 'panel.1panel.wizardHint',
    siteSteps: [
      'panel.1panel.siteStep1',
      'panel.1panel.siteStep2',
      'panel.1panel.siteStep3'
    ],
    siteConfPath: 'panel.1panel.siteConfPath',
    resultsIntro: 'panel.1panel.resultsIntro',
    siteMode: 'nginx-upload',
    proxyFiles: 'nginx',
    siteTitle: 'site.title',
    siteLead: 'site.lead',
    siteHint: 'site.noFile',
    guideOverview: ['guide.overview.secret', 'guide.overview.paste', 'guide.overview.overwrite', 'guide.overview.open'],
    guideSteps: [
      { titleKey: 'guide.1panel.pasteTitle', bodyKey: 'guide.1panel.pasteBody', files: ['compose', 'env'] },
      { titleKey: 'guide.1panel.overwriteTitle', bodyKey: 'guide.1panel.overwriteBody', files: ['nginx'], extraFiles: ['nginx-extra'] }
    ],
    // Baota-specific include patterns not used; 1Panel proxy includes stripped in transform
    proxyIncludeRe: /^[ \t]*include\s+[^;\n]*\/proxy\/\*\.conf\s*;[ \t]*$/gm
  },
  baota: {
    id: 'baota',
    label: 'panel.baota.label',
    siteRoot: function (d) { return '/www/wwwroot/' + d; },
    accessLog: function (d) { return '/www/wwwlogs/' + d + '.log'; },
    errorLog: function (d) { return '/www/wwwlogs/' + d + '.error.log'; },
    acmeRoot: function (d) { return '/www/wwwroot/' + d; },
    acmeComment: 'ACME (宝塔 SSL / certbot): webroot 在站点根 BEFORE catch-all. Other /.well-known/* via proxy.',
    envBadge: 'panel.baota.envBadge',
    envCopyLabel: 'panel.baota.envCopy',
    composeBadge: 'panel.baota.composeBadge',
    wizardHint: 'panel.baota.wizardHint',
    siteSteps: [
      'panel.baota.siteStep1',
      'panel.baota.siteStep2',
      'panel.baota.siteStep3'
    ],
    siteConfPath: 'panel.baota.siteConfPath',
    resultsIntro: 'panel.baota.resultsIntro',
    siteMode: 'nginx-upload',
    proxyFiles: 'nginx',
    siteTitle: 'site.title',
    siteLead: 'site.lead',
    siteHint: 'site.noFile',
    guideOverview: ['guide.overview.secret', 'guide.overview.paste', 'guide.overview.overwrite', 'guide.overview.open'],
    guideSteps: [
      { titleKey: 'guide.baota.pasteTitle', bodyKey: 'guide.baota.pasteBody', files: ['compose', 'env'] },
      { titleKey: 'guide.baota.overwriteTitle', bodyKey: 'guide.baota.overwriteBody', files: ['nginx'], extraFiles: ['nginx-extra'] }
    ],
    // 宝塔反向代理 / 扩展 include
    proxyIncludeRe: /^[ \t]*include\s+[^;\n]*(?:\/proxy\/|\/extension\/)[^;\n]*\*\.conf\s*;[ \t]*$/gm
  },
  generic: {
    id: 'generic',
    label: 'panel.generic.label',
    siteRoot: function (d) { return '/var/www/' + d + '/html'; },
    accessLog: function (d) { return '/var/log/nginx/' + d + '.access.log'; },
    errorLog: function (d) { return '/var/log/nginx/' + d + '.error.log'; },
    acmeRoot: function (d) { return '/var/www/' + d + '/html'; },
    acmeComment: 'ACME (certbot webroot): local root BEFORE catch-all. Other /.well-known/* via proxy.',
    envBadge: 'panel.generic.envBadge',
    envCopyLabel: 'panel.generic.envCopy',
    composeBadge: 'panel.generic.composeBadge',
    wizardHint: 'panel.generic.wizardHint',
    siteSteps: [
      'panel.generic.siteStep1',
      'panel.generic.siteStep2',
      'panel.generic.siteStep3'
    ],
    siteConfPath: 'panel.generic.siteConfPath',
    resultsIntro: 'panel.generic.resultsIntro',
    siteMode: 'nginx-upload',
    proxyFiles: 'nginx',
    siteTitle: 'site.title',
    siteLead: 'site.lead',
    siteHint: 'site.noFile',
    guideOverview: ['guide.overview.secret', 'guide.overview.placeStart', 'guide.overview.proxy', 'guide.overview.open'],
    guideSteps: [
      { titleKey: 'guide.generic.placeTitle', bodyKey: 'guide.generic.placeBody', files: ['compose', 'env'], command: 'cli' },
      { titleKey: 'guide.generic.proxyTitle', bodyKey: 'guide.generic.proxyBody', files: ['nginx'], extraFiles: ['nginx-extra'] }
    ],
    proxyIncludeRe: /^[ \t]*include\s+[^;\n]*\/proxy\/\*\.conf\s*;[ \t]*$/gm
  },
  aapanel: Object.assign(baotaLikePaths(), {
    id: 'aapanel',
    label: 'panel.aapanel.label',
    envBadge: 'panel.aapanel.envBadge',
    envCopyLabel: 'panel.aapanel.envCopy',
    composeBadge: 'panel.aapanel.composeBadge',
    wizardHint: 'panel.aapanel.wizardHint',
    siteSteps: ['panel.aapanel.siteStep1', 'panel.aapanel.siteStep2', 'panel.aapanel.siteStep3'],
    siteConfPath: 'panel.aapanel.siteConfPath',
    resultsIntro: 'panel.aapanel.resultsIntro',
    siteMode: 'nginx-upload',
    proxyFiles: 'nginx',
    siteTitle: 'site.title',
    siteLead: 'site.lead',
    siteHint: 'site.noFile',
    guideOverview: ['guide.overview.secret', 'guide.overview.paste', 'guide.overview.overwrite', 'guide.overview.open'],
    guideSteps: [
      { titleKey: 'guide.aapanel.pasteTitle', bodyKey: 'guide.aapanel.pasteBody', files: ['compose', 'env'] },
      { titleKey: 'guide.aapanel.overwriteTitle', bodyKey: 'guide.aapanel.overwriteBody', files: ['nginx'], extraFiles: ['nginx-extra'] }
    ]
  }),
  portainer: Object.assign(linuxNginxPaths(), {
    id: 'portainer',
    label: 'panel.portainer.label',
    envBadge: 'panel.portainer.envBadge',
    envCopyLabel: 'panel.portainer.envCopy',
    composeBadge: 'panel.portainer.composeBadge',
    wizardHint: 'panel.portainer.wizardHint',
    siteSteps: ['panel.portainer.siteStep1', 'panel.portainer.siteStep2', 'panel.portainer.siteStep3'],
    siteConfPath: 'panel.portainer.siteConfPath',
    resultsIntro: 'panel.portainer.resultsIntro',
    siteMode: 'nginx-upload',
    proxyFiles: 'nginx',
    siteTitle: 'site.title',
    siteLead: 'site.lead',
    siteHint: 'site.noFile',
    guideOverview: ['guide.overview.secret', 'guide.overview.paste', 'guide.overview.proxy', 'guide.overview.open'],
    guideSteps: [
      { titleKey: 'guide.portainer.pasteTitle', bodyKey: 'guide.portainer.pasteBody', files: ['compose', 'env'] },
      { titleKey: 'guide.portainer.proxyTitle', bodyKey: 'guide.portainer.proxyBody', files: ['nginx'], extraFiles: ['nginx-extra'] }
    ]
  }),
  dockge: Object.assign(linuxNginxPaths(), {
    id: 'dockge',
    label: 'panel.dockge.label',
    envBadge: 'panel.dockge.envBadge',
    envCopyLabel: 'panel.dockge.envCopy',
    composeBadge: 'panel.dockge.composeBadge',
    wizardHint: 'panel.dockge.wizardHint',
    siteSteps: ['panel.dockge.siteStep1', 'panel.dockge.siteStep2', 'panel.dockge.siteStep3'],
    siteConfPath: 'panel.dockge.siteConfPath',
    resultsIntro: 'panel.dockge.resultsIntro',
    siteMode: 'nginx-upload',
    proxyFiles: 'nginx',
    siteTitle: 'site.title',
    siteLead: 'site.lead',
    siteHint: 'site.noFile',
    guideOverview: ['guide.overview.secret', 'guide.overview.paste', 'guide.overview.proxy', 'guide.overview.open'],
    guideSteps: [
      { titleKey: 'guide.dockge.pasteTitle', bodyKey: 'guide.dockge.pasteBody', files: ['compose', 'env'] },
      { titleKey: 'guide.dockge.proxyTitle', bodyKey: 'guide.dockge.proxyBody', files: ['nginx'], extraFiles: ['nginx-extra'] }
    ]
  }),
  coolify: Object.assign(linuxNginxPaths(), {
    id: 'coolify',
    label: 'panel.coolify.label',
    envBadge: 'panel.coolify.envBadge',
    envCopyLabel: 'panel.coolify.envCopy',
    composeBadge: 'panel.coolify.composeBadge',
    wizardHint: 'panel.coolify.wizardHint',
    siteSteps: ['panel.coolify.siteStep1', 'panel.coolify.siteStep2', 'panel.coolify.siteStep3'],
    siteConfPath: '',
    resultsIntro: 'panel.coolify.resultsIntro',
    siteMode: 'none',
    proxyFiles: 'none',
    siteTitle: 'site.titlePlatform',
    siteLead: 'site.leadPlatform',
    siteHint: 'site.hintPlatform',
    guideOverview: ['guide.overview.secret', 'guide.overview.paste', 'guide.overview.domain', 'guide.overview.open'],
    guideSteps: [
      { titleKey: 'guide.coolify.pasteTitle', bodyKey: 'guide.coolify.pasteBody', files: ['compose', 'env'] },
      { titleKey: 'guide.coolify.domainTitle', bodyKey: 'guide.coolify.domainBody' }
    ]
  }),
  dokploy: Object.assign(linuxNginxPaths(), {
    id: 'dokploy',
    label: 'panel.dokploy.label',
    envBadge: 'panel.dokploy.envBadge',
    envCopyLabel: 'panel.dokploy.envCopy',
    composeBadge: 'panel.dokploy.composeBadge',
    wizardHint: 'panel.dokploy.wizardHint',
    siteSteps: ['panel.dokploy.siteStep1', 'panel.dokploy.siteStep2', 'panel.dokploy.siteStep3'],
    siteConfPath: '',
    resultsIntro: 'panel.dokploy.resultsIntro',
    siteMode: 'none',
    proxyFiles: 'none',
    siteTitle: 'site.titlePlatform',
    siteLead: 'site.leadPlatform',
    siteHint: 'site.hintPlatform',
    guideOverview: ['guide.overview.secret', 'guide.overview.paste', 'guide.overview.domain', 'guide.overview.open'],
    guideSteps: [
      { titleKey: 'guide.dokploy.pasteTitle', bodyKey: 'guide.dokploy.pasteBody', files: ['compose', 'env'] },
      { titleKey: 'guide.dokploy.domainTitle', bodyKey: 'guide.dokploy.domainBody' }
    ]
  }),
  npm: Object.assign(linuxNginxPaths(), {
    id: 'npm',
    label: 'panel.npm.label',
    envBadge: 'panel.npm.envBadge',
    envCopyLabel: 'panel.npm.envCopy',
    composeBadge: 'panel.npm.composeBadge',
    wizardHint: 'panel.npm.wizardHint',
    siteSteps: ['panel.npm.siteStep1', 'panel.npm.siteStep2', 'panel.npm.siteStep3'],
    siteConfPath: '',
    resultsIntro: 'panel.npm.resultsIntro',
    siteMode: 'none',
    proxyFiles: 'none',
    siteTitle: 'site.titleNpm',
    siteLead: 'site.leadNpm',
    siteHint: 'site.hintNpm',
    guideOverview: ['guide.overview.secret', 'guide.overview.placeStart', 'guide.overview.proxy', 'guide.overview.open'],
    guideSteps: [
      { titleKey: 'guide.npm.placeTitle', bodyKey: 'guide.npm.placeBody', files: ['compose', 'env'], command: 'cli' },
      { titleKey: 'guide.npm.proxyTitle', bodyKey: 'guide.npm.proxyBody' }
    ]
  }),
  caddy: Object.assign(linuxNginxPaths(), {
    id: 'caddy',
    label: 'panel.caddy.label',
    envBadge: 'panel.caddy.envBadge',
    envCopyLabel: 'panel.caddy.envCopy',
    composeBadge: 'panel.caddy.composeBadge',
    wizardHint: 'panel.caddy.wizardHint',
    siteSteps: ['panel.caddy.siteStep1', 'panel.caddy.siteStep2', 'panel.caddy.siteStep3'],
    siteConfPath: 'panel.caddy.siteConfPath',
    resultsIntro: 'panel.caddy.resultsIntro',
    siteMode: 'none',
    proxyFiles: 'caddy',
    siteTitle: 'site.titleCaddy',
    siteLead: 'site.leadCaddy',
    siteHint: 'site.hintCaddy',
    guideOverview: ['guide.overview.secret', 'guide.overview.placeStart', 'guide.overview.proxy', 'guide.overview.open'],
    guideSteps: [
      { titleKey: 'guide.caddy.placeTitle', bodyKey: 'guide.caddy.placeBody', files: ['compose', 'env'], command: 'cli' },
      { titleKey: 'guide.caddy.proxyTitle', bodyKey: 'guide.caddy.proxyBody', files: ['caddy'] }
    ]
  })
};

function getPanelProfile(panelId) {
  return PANEL_PROFILES[panelId] || PANEL_PROFILES['1panel'];
}


var I18N_FALLBACK = {
  "common.optional": "可选",
  "common.copy": "复制",
  "common.download": "下载",
  "common.copied": "已复制",
  "common.next": "下一步",
  "common.start": "开始",
  "common.generate": "生成配置",
  "common.remove": "移除",
  "common.selectPlaceholder": "请选择",
  "common.backAria": "返回{label}",
  "app.aria": "Myriad 安装配置",
  "app.brand": "配置生成",
  "wizard.welcome": "欢迎",
  "wizard.panel": "部署",
  "wizard.domain": "域名",
  "wizard.site": "站点",
  "wizard.database": "数据库",
  "wizard.limits": "限额",
  "wizard.advanced": "高级",
  "wizard.progress": "{done} / {total}",
  "welcome.title": "准备安装配置",
  "welcome.lead": "选择部署方式并填写站点域名。产物是官方三进程拓扑（web + federation-worker + persona-worker）。部分方式须先创建站点并完成证书配置。密钥与镜像版本将自动填入。",
  "welcome.feature.panel": "选择方式",
  "welcome.feature.domain": "填写域名",
  "welcome.feature.site": "准备站点",
  "welcome.feature.files": "导出文件",
  "welcome.note": "本工具仅生成配置文件，不会修改服务器。",
  "panel.title": "选择部署方式",
  "panel.lead": "请选择当前使用的面板、编排界面或外层反代。若直接使用 Docker，请选择「命令行」。",
  "panel.group": "部署方式",
  "panel.1panel.desc": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "panel.baota.desc": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "panel.generic.desc": "使用 docker compose 在命令行启动",
  "panel.1panel.wizardHint": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "panel.baota.wizardHint": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "panel.generic.wizardHint": "生成后，请将两个文件置于同一目录，并执行 docker compose up -d。",
  "panel.1panel.envBadge": "实体 .env 文件 · 保密",
  "panel.baota.envBadge": "实体 .env 文件 · 保密",
  "panel.generic.envBadge": "实体 .env 文件 · 保密",
  "panel.1panel.envCopy": "复制到 1Panel",
  "panel.baota.envCopy": "复制 .env",
  "panel.generic.envCopy": "复制 .env",
  "panel.1panel.composeBadge": "固定主机目录中的 Compose",
  "panel.baota.composeBadge": "固定主机目录中的 Compose",
  "panel.generic.composeBadge": "固定主机目录中的 Compose",
  "panel.baota.label": "宝塔面板",
  "panel.baota.short": "宝塔",
  "panel.generic.label": "通用 / CLI",
  "panel.generic.short": "命令行",
  "panel.1panel.siteStep1": "打开 1Panel → 网站，创建 {domain}",
  "panel.1panel.siteStep2": "申请并启用 SSL",
  "panel.1panel.siteStep3": "将站点配置文件拖放到下方",
  "panel.1panel.siteConfPath": "亦可在服务器网站目录或 OpenResty conf.d 中查找 {domain}.conf",
  "panel.1panel.resultsIntro": "先保存全部文件，再按 DEPLOY.md 中所选平台的步骤部署。",
  "panel.baota.siteStep1": "打开宝塔 → 网站，添加 {domain}",
  "panel.baota.siteStep2": "在站点设置中申请 SSL",
  "panel.baota.siteStep3": "将站点配置文件拖放到下方",
  "panel.baota.siteConfPath": "常见路径：/www/server/panel/vhost/nginx/{domain}.conf",
  "panel.baota.resultsIntro": "先保存全部文件，再按 DEPLOY.md 中所选平台的步骤部署。",
  "panel.generic.siteStep1": "先为 {domain} 签发证书",
  "panel.generic.siteStep2": "确认 HTTPS 可正常访问",
  "panel.generic.siteStep3": "将现有 Nginx 配置拖放到下方",
  "panel.generic.siteConfPath": "常见路径：/etc/nginx/sites-available/{domain} 或 /etc/nginx/conf.d/{domain}.conf",
  "panel.generic.resultsIntro": "先保存全部文件，再按 DEPLOY.md 中所选平台的步骤部署。",
  "domain.title": "站点域名",
  "domain.lead": "站点将通过此地址访问 Myriad。无需填写 https://。",
  "domain.main": "主域名",
  "domain.mainHint": "例如 myriad.example.com",
  "domain.extra": "额外域名",
  "domain.extraHint": "如无额外域名，请留空",
  "domain.httpPort": "本机 HTTP 端口",
  "domain.httpPortHint": "外层反代转发到这个端口。默认 18080，避免和常见的 8080 应用抢口。",
  "site.title": "准备站点与证书",
  "site.lead": "请先创建站点并完成 SSL，再上传现有 .conf。将尽量保留证书配置，仅改为整站反代。",
  "site.noDomain": "请先返回上一步填写域名。",
  "site.currentDomain": "当前域名",
  "site.fallbackDomain": "此域名",
  "site.confNamed": "{name} .conf",
  "site.dropMain": "将已配置 SSL 的 .conf 拖放到此处",
  "site.dropExtra": "将额外域名的 .conf 拖放到此处",
  "site.noFile": "未上传文件时将生成默认配置，证书需随后自行补全。",
  "db.title": "选择数据库部署方式",
  "db.lead": "首次安装建议使用内置 PostgreSQL。若已有可用实例，请选择外置。",
  "db.modeLabel": "数据库部署方式",
  "db.bundled": "内置",
  "db.bundledDesc": "随编排一并部署，无需另行建库",
  "db.external": "外置",
  "db.externalDesc": "填写现有数据库的连接信息",
  "db.bundledHint": "数据库名、用户与密码将自动写入。同时生成互不相同的 worker 库口令，不复用管理员密码。",
  "db.host": "主机",
  "db.port": "端口",
  "db.name": "数据库名",
  "db.user": "用户名",
  "db.sslmode": "sslmode",
  "db.sslUnset": "不设置",
  "db.extraNetwork": "外部数据库共享网（可选）",
  "db.extraNetworkHint": "外部数据库共享网（可选）",
  "db.password": "数据库密码",
  "db.passwordPlaceholder": "请填写外置数据库的实际密码",
  "db.genPassword": "生成随机密码",
  "db.hostPlaceholder": "host.docker.internal 或 IP",
  "limits.title": "资源配置",
  "limits.lead": "请按服务器可用资源选择限额。不确定时请使用推荐档。federation-worker / persona-worker 使用官方固定限额，不随此档改。",
  "limits.group": "资源档",
  "limits.small": "小型",
  "limits.smallDesc": "约 1–2 GB",
  "limits.standard": "推荐",
  "limits.standardDesc": "约 2–4 GB",
  "limits.large": "宽裕",
  "limits.largeDesc": "4 GB 以上",
  "limits.custom": "自定义限额",
  "limits.hintSmall": "小型档：数据库 0.5 核 / 512M，后端 1 核 / 1G，前端 0.5 核 / 256M。glibc arena 2。已自动启用内存节约。",
  "limits.hintStandard": "推荐档：数据库 1 核 / 1G，后端 2 核 / 2G，前端 1 核 / 512M。glibc arena 4。",
  "limits.hintLarge": "宽裕档：数据库 2 核 / 2G，后端 2 核 / 2G，前端 1 核 / 1G。glibc arena 8。",
  "limits.hintCustom": "请分别填写各服务的 CPU 与内存。内存格式如 512M、2G。",
  "limits.db": "数据库",
  "limits.dbDesc": "供内置 PostgreSQL 使用。选择外置时不会生成该容器。",
  "limits.backend": "后端",
  "limits.backendDesc": "web 进程。federation-worker 固定 0.5 核 / 512M，persona-worker 固定 1 核 / 1G。",
  "limits.frontend": "前端",
  "limits.frontendDesc": "站点页面。",
  "limits.cpu": "CPU（核）",
  "limits.memory": "内存",
  "limits.advanced": "高级选项",
  "advanced.title": "高级选项",
  "advanced.lead": "默认配置已可用于生产。无特殊需求时可直接生成。",
  "advanced.memorySaver": "内存节约",
  "advanced.memorySaverDesc": "收紧缓存、连接池与联邦并发。选择「小型」时将自动启用。",
  "advanced.images": "镜像版本",
  "advanced.refresh": "刷新",
  "advanced.refreshTitle": "从 Docker Hub 刷新",
  "advanced.app": "应用",
  "advanced.proxy": "反代",
  "advanced.updater": "更新器",
  "advanced.channel": "通道",
  "advanced.cosign": "签名校验",
  "advanced.cosignOff": "off（需双钥匙）",
  "advanced.autoPlaceholder": "自动获取…",
  "advanced.entry": "入口",
  "advanced.bind": "监听地址",
  "advanced.httpPort": "HTTP 端口",
  "advanced.networks": "Docker 网络",
  "advanced.netBusiness": "业务网",
  "advanced.netAdmin": "管理网",
  "advanced.netGuard": "守卫网",
  "advanced.pgVersion": "PostgreSQL 版本",
  "done.title": "按下列顺序完成部署",
  "done.lead": "请先保存安装暗号，再按面板说明放置文件。",
  "done.secretTitle": "保存安装暗号",
  "done.secretBody": "首次打开站点并创建所有者时须填写。亦可复制安装链接，打开后向导将自动填入。",
  "done.copySecret": "复制暗号",
  "done.copyLink": "复制链接",
  "done.filesKicker": "全部文件",
  "done.badgeCompose": "编排",
  "done.badgeEnv": "密钥 · 请勿公开",
  "done.badgeNginx": "反代",
  "done.badgeExtra": "额外域名",
  "done.badgeDeploy": "步骤",
  "done.badgeCheck": "自检",
  "done.validationName": "生成校验",
  "guide.fallbackDomain": "站点域名",
  "guide.copyFile": "复制 {label}",
  "guide.file.nginx": "站点 .conf",
  "guide.file.nginxExtra": "额外域名 .conf",
  "guide.copyCommand": "复制命令",
  "guide.overview.secret": "保存暗号",
  "guide.overview.placeStart": "放置文件并启动",
  "guide.overview.proxy": "接入反代",
  "guide.overview.open": "打开站点",
  "guide.overview.paste": "粘贴编排",
  "guide.overview.overwrite": "覆盖配置",
  "guide.generic.placeTitle": "将文件置于同一目录并启动",
  "guide.generic.placeBody": "在服务器创建目录，放入 docker-compose.yml 与 .env，然后执行命令。",
  "guide.generic.proxyTitle": "接入外层反代",
  "guide.generic.proxyBody": "将生成的 {domain}.conf 放入 Nginx，整站反代至 {bind}。请勿仅反代 /api。",
  "guide.baota.pasteTitle": "将编排粘贴至宝塔",
  "guide.baota.pasteBody": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "guide.baota.overwriteTitle": "覆盖站点配置",
  "guide.baota.overwriteBody": "打开宝塔网站 → 设置 → 配置文件，用生成的 {domain}.conf 覆盖。反代目标为 {bind}，且必须为整站 /。",
  "guide.1panel.pasteTitle": "将编排粘贴至 1Panel",
  "guide.1panel.pasteBody": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "guide.1panel.guardTitle": "安装宿主 Guard 策略",
  "guide.1panel.guardBody": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "done.badgeGuard": "由 Guard 自动写入",
  "error.needUpdaterDigest": "Guard 必须钉死 updater 镜像 digest。请填写 vX.Y.Z@sha256:<64hex>，或等 Docker Hub 解析完成后再生成。",
  "guide.1panel.overwriteTitle": "覆盖站点配置",
  "guide.1panel.overwriteBody": "打开 1Panel 网站 → 配置文件，用生成的 {domain}.conf 覆盖。目标为 http://{bind}，且必须整站反代。",
  "guide.openTitle": "打开站点并创建所有者",
  "guide.openBody": "容器启动后打开安装链接。向导将自动填入暗号。",
  "notify.success": "成功",
  "notify.error": "错误",
  "notify.info": "提示",
  "notify.noSecret": "尚未生成安装暗号",
  "notify.noLink": "尚未生成安装链接",
  "notify.copied": "已复制到剪贴板",
  "notify.copyFailed": "复制失败，请手动选择并复制",
  "notify.downloadOk": "文件已下载：{filename}",
  "notify.downloadStarted": "已开始下载：{filename}",
  "notify.generated": "配置已生成。请先复制安装暗号，创建所有者时须填写。",
  "notify.tagsAligned": "已更新为各镜像最新 versioned tag",
  "notify.tagsMixed": "已更新 tag（backend 与 frontend 版本不一致）",
  "notify.tagsFailed": "获取最新版本失败：{message}",
  "error.needMainDomain": "请填写主域名",
  "error.badMainDomain": "主域名格式无效",
  "error.badExtraDomain": "额外域名格式无效",
  "error.badDbName": "数据库名只能使用小写字母、数字和下划线，并以字母开头",
  "error.badDbUser": "数据库用户名只能使用小写字母、数字和下划线，并以字母开头",
  "error.badDbHost": "请填写有效的数据库主机（IP / 主机名 / host.docker.internal）",
  "error.badDbPort": "数据库端口无效",
  "error.badSslmode": "sslmode 无效",
  "error.badExtraNetwork": "外部数据库共享网络名不合法：需以字母或数字开头，只能包含字母、数字、_、.、-。",
  "error.needDbPassword": "请填写外置数据库密码",
  "error.badHttpBind": "HTTP 监听地址无效",
  "error.badHttpPort": "HTTP 端口无效",
  "error.badPgVersion": "PostgreSQL 主版本须为 {min}–{max} 的整数（当前镜像线）",
  "error.emptyTags": "镜像 tag 为空且无法自动获取，请点击「刷新」或手动填写",
  "error.badCpu": "CPU 数量必须是大于 0 的数字",
  "error.badMemory": "内存须为 16M–256G（如 512M、2G）；禁止 0M 与超大值",
  "error.needTags": "请填写完整的镜像 tag",
  "error.badTag": "请填写版本标签 vX.Y.Z / vX.Y.Z-rc.N；仅 updater 可附加 @sha256:<64hex>，禁止 latest。",
  "error.netEmpty": "{key} 不能为空",
  "error.netInvalid": "{key} 不是合法的 Docker 网络名",
  "error.netDuplicate": "{prev} 与 {key} 使用了相同的 Docker 网络名「{value}」，请改为互不相同",
  "error.netExtraClash": "{key} 与附加 Docker 子网使用了相同的网络名「{value}」，两者必须不同",
  "error.generateFailed": "生成失败",
  "error.uploadTooLarge": "Nginx 配置不能超过 {max}KB（当前 {current}KB）",
  "error.uploadType": "请上传 .conf 文本文件",
  "error.uploadNotText": "无法以文本读取该文件",
  "error.uploadNul": "已拒绝含 NUL 的二进制文件",
  "error.uploadTooLong": "文件内容超过大小上限",
  "error.uploadRead": "读取文件失败",
  "error.domainNote": "请先填写主域名",
  "error.domainFormat": "主域名格式无效，请写成 myriad.example.com 这样的主机名",
  "error.extraFormat": "额外域名格式无效；如无额外域名，请留空",
  "error.dbHostStep": "请填写外置数据库的主机地址",
  "error.dbPasswordStep": "请填写外置数据库密码",
  "tags.loading": "正在获取最新版本…",
  "tags.loadingHub": "正在用 GitHub Release 确认版本，并查询 Docker Hub…",
  "tags.githubConfirmed": "GitHub Release 已确认",
  "tags.githubOnly": "Docker Hub 未完整确认，已按 GitHub Release 确认",
  "tags.sourcesEmpty": "GitHub Release 与 Docker Hub 都没有可用的稳定版本标签（vX.Y.Z）{detail}",
  "tags.unresolved": "部分组件未找到稳定版本，请检查来源或手动填写",
  "tags.changedDuringGeneration": "镜像版本已更改，本次生成已取消，请重新生成",
  "tags.githubHttp": "GitHub HTTP {status}",
  "tags.githubUnavailable": "当前环境无法请求 GitHub",
  "tags.aligned": "各仓独立最新",
  "tags.mismatch": "backend 与 frontend tag 不一致",
  "tags.partialFail": "部分仓库失败：{detail}",
  "tags.resolved": "已解析：MYRIAD={myriad} · PROXY={proxy} · UPDATER={updater} · {align}{fail}（业务使用版本标签；Guard / updater 固定 digest）",
  "tags.failStatus": "获取失败：{message}。请手动填写 versioned tag。",
  "tags.hubEmpty": "Docker Hub 上未找到可用的 versioned tag（vX.Y.Z）{detail}",
  "tags.hubUnavailable": "当前环境无法请求 Docker Hub",
  "tags.hubHttp": "Docker Hub HTTP {status}",
  "nginx.summary.defaultTemplate": "使用默认 Nginx 模板（未上传）",
  "nginx.summary.rewroteDomain": "基于上传配置改写域名 → {domain}",
  "nginx.summary.rewroteLocation": "已将 location / 指向 Myriad proxy（整站反代）",
  "nginx.summary.injectedAcme": "已注入 ACME challenge 本地 root",
  "nginx.summary.bytes": "原文 {before} 字节 → 结果 {after} 字节",
  "nginx.summary.unchanged": "内容未变化（请人工核对 server_name / proxy_pass）",
  "nginx.summary.nginxTRequired": "手写解析器不能替代 nginx -t；上线前请在目标机执行校验命令",
  "validation.envOk": "✓ .env 密钥白名单与再解析通过",
  "validation.proxyOk": "✓ PROXY_ALLOW_DIRECT_UPDATER=false（单次）",
  "validation.workersOk": "✓ federation-worker / persona-worker 与 proxy 上游已写入",
  "validation.digestPinned": "✓ Guard / updater 已固定镜像 digest",
  "validation.mutableTag": "✓ 业务使用可更新的版本标签；Guard / updater 固定 digest",
  "validation.nginxPrefix": "Nginx：",
  "panel.aapanel.desc": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "panel.aapanel.wizardHint": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "panel.aapanel.envBadge": "实体 .env 文件 · 保密",
  "panel.aapanel.envCopy": "复制 .env",
  "panel.aapanel.composeBadge": "固定主机目录中的 Compose",
  "panel.aapanel.label": "aaPanel",
  "panel.aapanel.siteStep1": "打开 aaPanel → Website，添加 {domain}",
  "panel.aapanel.siteStep2": "在站点设置中申请 SSL",
  "panel.aapanel.siteStep3": "将站点配置文件拖放到下方",
  "panel.aapanel.siteConfPath": "常见路径：/www/server/panel/vhost/nginx/{domain}.conf",
  "panel.aapanel.resultsIntro": "先保存全部文件，再按 DEPLOY.md 中所选平台的步骤部署。",
  "panel.portainer.desc": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "panel.portainer.wizardHint": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "panel.portainer.envBadge": "实体 .env 文件 · 保密",
  "panel.portainer.envCopy": "复制 .env",
  "panel.portainer.composeBadge": "固定主机目录中的 Compose",
  "panel.portainer.label": "Portainer",
  "panel.portainer.siteStep1": "先启动 Stack，再为 {domain} 准备外层反代",
  "panel.portainer.siteStep2": "申请并启用 SSL",
  "panel.portainer.siteStep3": "若使用 Nginx，将现有 .conf 拖放到下方",
  "panel.portainer.siteConfPath": "常见路径：/etc/nginx/sites-available/{domain} 或 /etc/nginx/conf.d/{domain}.conf",
  "panel.portainer.resultsIntro": "先保存全部文件，再按 DEPLOY.md 中所选平台的步骤部署。",
  "panel.dockge.desc": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "panel.dockge.wizardHint": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "panel.dockge.envBadge": "实体 .env 文件 · 保密",
  "panel.dockge.envCopy": "复制 .env",
  "panel.dockge.composeBadge": "固定主机目录中的 Compose",
  "panel.dockge.label": "Dockge",
  "panel.dockge.siteStep1": "先启动 compose 项目，再为 {domain} 准备外层反代",
  "panel.dockge.siteStep2": "申请并启用 SSL",
  "panel.dockge.siteStep3": "若使用 Nginx，将现有 .conf 拖放到下方",
  "panel.dockge.siteConfPath": "常见路径：/etc/nginx/sites-available/{domain} 或 /etc/nginx/conf.d/{domain}.conf",
  "panel.dockge.resultsIntro": "先保存全部文件，再按 DEPLOY.md 中所选平台的步骤部署。",
  "panel.coolify.desc": "保留主机 Compose 编排，使用平台 Traefik 反代",
  "panel.coolify.wizardHint": "保留主机 Compose 编排，使用平台 Traefik 反代",
  "panel.coolify.envBadge": "实体 .env 文件 · 保密",
  "panel.coolify.envCopy": "复制 .env",
  "panel.coolify.composeBadge": "固定主机目录中的 Compose",
  "panel.coolify.label": "Coolify",
  "panel.coolify.siteStep1": "按生成说明在主机固定目录启动 Myriad",
  "panel.coolify.siteStep2": "让平台反代接入业务网，导入生成的动态路由",
  "panel.coolify.siteStep3": "检查域名、HTTPS 和 WebSocket，不让平台改写 Myriad 编排",
  "panel.coolify.resultsIntro": "先保存全部文件，再按 DEPLOY.md 中所选平台的步骤部署。",
  "panel.dokploy.desc": "保留主机 Compose 编排，使用平台 Traefik 反代",
  "panel.dokploy.wizardHint": "保留主机 Compose 编排，使用平台 Traefik 反代",
  "panel.dokploy.envBadge": "实体 .env 文件 · 保密",
  "panel.dokploy.envCopy": "复制 .env",
  "panel.dokploy.composeBadge": "固定主机目录中的 Compose",
  "panel.dokploy.label": "Dokploy",
  "panel.dokploy.siteStep1": "按生成说明在主机固定目录启动 Myriad",
  "panel.dokploy.siteStep2": "让平台反代接入业务网，导入生成的动态路由",
  "panel.dokploy.siteStep3": "检查域名、HTTPS 和 WebSocket，不让平台改写 Myriad 编排",
  "panel.dokploy.resultsIntro": "先保存全部文件，再按 DEPLOY.md 中所选平台的步骤部署。",
  "panel.npm.desc": "用 compose 启动后，在 Nginx Proxy Manager 中新建 Proxy Host",
  "panel.npm.wizardHint": "生成后，先启动编排，再在 NPM 中将域名整站转发到本机端口。",
  "panel.npm.envBadge": "实体 .env 文件 · 保密",
  "panel.npm.envCopy": "复制 .env",
  "panel.npm.composeBadge": "固定主机目录中的 Compose",
  "panel.npm.label": "Nginx Proxy Manager",
  "panel.npm.siteStep1": "先启动 docker compose",
  "panel.npm.siteStep2": "创建 {domain} 的 Proxy Host，指向业务网内的 myriad-proxy:80",
  "panel.npm.siteStep3": "启用 SSL、Force SSL 与 WebSocket，且必须整站转发",
  "panel.npm.resultsIntro": "先保存全部文件，再按 DEPLOY.md 中所选平台的步骤部署。",
  "panel.caddy.desc": "用 compose 启动，外层使用 Caddy 自动 HTTPS",
  "panel.caddy.wizardHint": "生成后，将两个文件置于同一目录启动，再使用生成的 Caddyfile。",
  "panel.caddy.envBadge": "实体 .env 文件 · 保密",
  "panel.caddy.envCopy": "复制 .env",
  "panel.caddy.composeBadge": "固定主机目录中的 Compose",
  "panel.caddy.label": "Caddy",
  "panel.caddy.siteStep1": "先启动 docker compose",
  "panel.caddy.siteStep2": "将生成的 Caddyfile 交给 Caddy",
  "panel.caddy.siteStep3": "确认 80/443 由 Caddy 监听",
  "panel.caddy.siteConfPath": "常见路径：/etc/caddy/Caddyfile",
  "panel.caddy.resultsIntro": "先保存全部文件，再按 DEPLOY.md 中所选平台的步骤部署。",
  "site.titlePlatform": "在平台中绑定域名",
  "site.leadPlatform": "此类平台自带反代与证书。请在平台中添加域名，并确保整站转发到 Myriad，而不是仅转发 /api。",
  "site.hintPlatform": "无需上传 Nginx 配置。域名、证书与反代在所选平台中完成。",
  "site.titleNpm": "在 NPM 中接入站点",
  "site.leadNpm": "请先启动编排，再新建 Proxy Host。须整站转发、开启 WebSocket，并启用 SSL。",
  "site.hintNpm": "无需上传 Nginx 配置。完成页将说明 Proxy Host 的填写方式。",
  "site.titleCaddy": "准备 Caddy",
  "site.leadCaddy": "请先启动编排。将生成 Caddyfile，由 Caddy 负责自动 HTTPS 与整站反代。",
  "site.hintCaddy": "无需上传 Nginx 配置。生成结果中将包含 Caddyfile。",
  "guide.overview.domain": "绑定域名",
  "guide.aapanel.pasteTitle": "将编排粘贴至 aaPanel",
  "guide.aapanel.pasteBody": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "guide.aapanel.overwriteTitle": "覆盖站点配置",
  "guide.aapanel.overwriteBody": "打开 Website → 配置文件，用生成的 {domain}.conf 覆盖。反代目标为 {bind}，且必须为整站 /。",
  "guide.portainer.pasteTitle": "在 Portainer 中创建 Stack",
  "guide.portainer.pasteBody": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "guide.portainer.proxyTitle": "接入外层反代",
  "guide.portainer.proxyBody": "将生成的 {domain}.conf 放入 Nginx，或使用 Caddy / NPM，整站反代至 {bind}。请勿仅反代 /api。",
  "guide.dockge.pasteTitle": "在 Dockge 中创建项目",
  "guide.dockge.pasteBody": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "guide.dockge.proxyTitle": "接入外层反代",
  "guide.dockge.proxyBody": "将生成的 {domain}.conf 放入 Nginx，或使用 Caddy / NPM，整站反代至 {bind}。请勿仅反代 /api。",
  "guide.coolify.pasteTitle": "在 Coolify 中创建 Compose 服务",
  "guide.coolify.pasteBody": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "guide.coolify.domainTitle": "绑定域名与证书",
  "guide.coolify.domainBody": "为 {domain} 添加域名并启用 HTTPS。必须整站转发到 {bind}，并开启 WebSocket。请勿仅转发 /api。",
  "guide.dokploy.pasteTitle": "在 Dokploy 中创建 Compose 应用",
  "guide.dokploy.pasteBody": "在 Docker 主机固定目录保存 Compose、.env 和 Guard 策略，再按部署说明接入面板。",
  "guide.dokploy.domainTitle": "绑定域名与证书",
  "guide.dokploy.domainBody": "在 Domains 中添加 {domain} 并启用证书。必须整站转发到 {bind}，并开启 WebSocket。",
  "guide.npm.placeTitle": "将文件置于同一目录并启动",
  "guide.npm.placeBody": "在服务器创建目录，放入 docker-compose.yml 与 .env，然后执行命令。",
  "guide.npm.proxyTitle": "在 NPM 中新建 Proxy Host",
  "guide.npm.proxyBody": "Domain Names 填写站点域名。Forward 到 {bind}，Scheme 为 http，开启 Websockets 与 SSL。必须整站转发，请勿仅转发 /api。若 NPM 与 Myriad 不在同一网络，请改用可达的转发主机。",
  "guide.caddy.placeTitle": "将文件置于同一目录并启动",
  "guide.caddy.placeBody": "在服务器创建目录，放入 docker-compose.yml 与 .env，然后执行命令。",
  "guide.caddy.proxyTitle": "接入 Caddy",
  "guide.caddy.proxyBody": "将生成的 Caddyfile 交给 Caddy。reverse_proxy 指向 {bind}，并覆盖 {domain} 整站。请执行 caddy validate。",
  "done.badgeCaddy": "Caddy",
  "nginx.summary.caddy": "已生成 Caddyfile（自动 HTTPS，整站 reverse_proxy）",
  "nginx.summary.platformProxy": "反代与证书由所选平台处理，未生成 Nginx 配置",
  "validation.caddyPrefix": "Caddy：",
  "validation.proxyPrefix": "反代：",
  "upgrade.start": "升级已有编排",
  "upgrade.title": "升级已有编排",
  "upgrade.lead": "导入旧 Compose 和 .env，保留密钥与数据位置。文件只在当前页面处理，不会上传。",
  "upgrade.compose": "旧 docker-compose.yml",
  "upgrade.env": "旧 .env（含密钥）",
  "upgrade.composePlaceholder": "粘贴旧 Compose，或选择文件",
  "upgrade.envPlaceholder": "粘贴旧 .env，或选择文件",
  "upgrade.inspect": "读取并检查",
  "upgrade.continue": "使用这些设置继续",
  "upgrade.active": "正在升级：原数据库和密钥将保留，不会重新安装。",
  "upgrade.preserved": "将保留",
  "upgrade.added": "将补充",
  "upgrade.warnings": "需要注意",
  "upgrade.tooLarge": "单个文件不能超过 1 MB。",
  "upgrade.badFile": "无法读取配置，请检查文件格式。",
  "upgrade.inspected": "已读取。请核对下面的结果，再继续选择部署方式和目标版本。",
  "upgrade.resultTitle": "升级核对",
  "upgrade.resultLead": "先备份数据库与原文件，再按 DEPLOY.md 替换配置；不要删除数据卷。",
  "upgrade.envValidated": "✓ 原配置已解析；已有密钥保留并安全转义",
  "upgrade.generated": "升级配置已生成，请先查看升级核对和 DEPLOY.md。",
  "upgrade.verifyBody": "依次检查 backend 和两个 worker 的健康状态，再确认旧数据可见。已有站点无需重新创建所有者。",
  "deployment.root": "Docker 主机上的部署目录",
  "deployment.rootHint": "在这个实际目录保存 Compose 与 .env；仅填写面板环境变量不够。升级时必须填写原来的目录。",
  "deployment.save": "保存生成文件",
  "deployment.saveBody": "把文件保存到 {root}，docker-guard.env 放进其 guard-policy 子目录。不要把含密钥的文件提交到公开仓库。",
  "deployment.follow": "按平台说明部署",
  "deployment.followBody": "DEPLOY.md 包含所选平台的目录、启动和反代步骤。容器反代使用 myriad-proxy:80，不能填写容器自己的 127.0.0.1。",
  "deployment.verify": "检查站点与三个进程",
  "deployment.verifyBody": "检查 backend、federation-worker 和 persona-worker，再打开域名检查 HTTPS。首次安装按提示创建所有者。",
  "error.badComposeRoot": "请输入原 Docker 主机上的绝对部署目录，如 /opt/myriad；不能含空格、.. 或控制字符。",
  "error.upgradeFrom": "旧站是 {from}，不能直接升级到 {target}。请先把 Myriad 版本选为 {min}，生成并启动一次，再升级到 {target}。",
  "error.storageUpdater": "目录存储要求 updater/Guard 稳定版 v0.5.8 或更新版本。请等待兼容版本发布并选择该版本；旧命名卷升级会保留原卷。",
  "error.businessDigest": "业务和 proxy 版本请填写版本标签，不要附加 digest；更新器需要切换这些标签。Guard 和 updater 会单独锁定 digest。"
};

function interpolateI18n(raw, params) {
  if (!params || String(raw).indexOf('{') === -1) return raw;
  Object.keys(params).forEach(function (name) {
    raw = String(raw).split('{' + name + '}').join(String(params[name]));
  });
  return raw;
}

function t(key, params) {
  var raw = null;
  try {
    if (typeof Tapp !== 'undefined' && Tapp.i18n && typeof Tapp.i18n.t === 'function') {
      raw = Tapp.i18n.t(key, params || {});
    }
  } catch (_) { /* local harness */ }
  if (!raw || raw === key) raw = I18N_FALLBACK[key] || key;
  return interpolateI18n(String(raw), params);
}

function applyStaticI18n() {
  document.querySelectorAll('[data-i18n]').forEach(function (node) {
    node.textContent = t(node.getAttribute('data-i18n'));
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(function (node) {
    node.setAttribute('placeholder', t(node.getAttribute('data-i18n-placeholder')));
  });
  document.querySelectorAll('[data-i18n-title]').forEach(function (node) {
    node.setAttribute('title', t(node.getAttribute('data-i18n-title')));
  });
  document.querySelectorAll('[data-i18n-aria-label]').forEach(function (node) {
    node.setAttribute('aria-label', t(node.getAttribute('data-i18n-aria-label')));
  });
}

function refreshCustomSelects() {
  document.querySelectorAll('.cg-select').forEach(function (root) {
    if (typeof root.cgRebuildOptions === 'function') root.cgRebuildOptions();
  });
}

function applyDoneResultChrome() {
  var panel = getPanelProfile(state.panelId || selectedPanelIdFromUi());
  var resultsIntro = document.getElementById('results-intro');
  if (resultsIntro) resultsIntro.textContent = t(panel.resultsIntro);
  var envBadge = document.getElementById('badge-env');
  if (envBadge) envBadge.textContent = t(panel.envBadge);
  var composeBadge = document.getElementById('badge-compose');
  if (composeBadge) composeBadge.textContent = t(panel.composeBadge);
  var envCopyBtn = document.querySelector('.btn-copy[data-target="env"]');
  if (envCopyBtn) {
    envCopyBtn.textContent = t(panel.envCopyLabel || 'common.copy');
  }
}

function applyResolvedTagStatus(resolved) {
  if (!resolved) return;
  var alignNote = resolved.versionAligned ? t('tags.aligned') : t('tags.mismatch');
  var sourceNote = '';
  if (resolved.githubConfirmed) {
    sourceNote = ' · ' + (resolved.hubConfirmed ? t('tags.githubConfirmed') : t('tags.githubOnly'));
  }
  var showHubFailures = resolved.failures && resolved.failures.length && !resolved.githubConfirmed;
  var incomplete = !resolved.myriadTag || !resolved.proxyTag || !resolved.updaterTag;
  var failNote = sourceNote + (showHubFailures
    ? ' · ' + t('tags.partialFail', { detail: resolved.failures.join('; ') })
    : '') + (incomplete ? ' · ' + t('tags.unresolved') : '');
  setTagStatus(
    t('tags.resolved', {
      myriad: resolved.myriadTag,
      proxy: resolved.proxyTag,
      updater: resolved.updaterTag,
      align: alignNote,
      fail: failNote
    }),
    showHubFailures || incomplete ? 'error' : 'ok'
  );
}

function refreshTagStatusI18n() {
  if (typeof tagFetchState === 'undefined') return;
  if (tagFetchState.loading) {
    setTagStatus(t('tags.loadingHub'), 'loading');
    return;
  }
  if (tagFetchState.lastResolved) {
    applyResolvedTagStatus(tagFetchState.lastResolved);
    return;
  }
  if (tagFetchState.lastError) {
    setTagStatus(t('tags.failStatus', { message: tagFetchState.lastError }), 'error');
  }
}

function refreshDynamicI18n() {
  applyStaticI18n();
  renderWizardChrome(wizardStep, 'fade');
  syncSiteStepUi();
  var info = document.getElementById('panel-mode-hint');
  if (info) info.textContent = t(getPanelProfile(selectedPanelIdFromUi()).wizardHint);
  var hint = document.getElementById('limit-preset-hint');
  var customBtn = document.getElementById('limit-preset-custom');
  var isCustom = customBtn && customBtn.getAttribute('aria-pressed') === 'true';
  if (hint) {
    if (isCustom) hint.textContent = t('limits.hintCustom');
    else {
      var selected = document.querySelector('input[name="limit-preset"]:checked');
      var mode = (selected && selected.value) || 'standard';
      if (LIMIT_PRESETS[mode]) hint.textContent = t(LIMIT_PRESETS[mode].hintKey);
    }
  }
  refreshCustomSelects();
  if (wizardStep === 'done' && state.mainDomain) {
    applyDoneResultChrome();
    renderDoneGuide(state.panelId || selectedPanelIdFromUi(), {
      domain: state.mainDomain,
      extraDomain: state.extraDomain,
      httpPort: state.httpPort,
      httpBind: state.httpBindAddress,
      external: state.dbMode === 'external'
    });
  }
  refreshTagStatusI18n();
}


function buildDoneGuide(panelId, ctx) {
  var files = ['compose', 'env', 'guard', 'deploy'];
  var profile = getPanelProfile(panelId);
  if (profile.proxyFiles === 'nginx') {
    files.push('nginx');
    if (ctx.extraDomain) files.push('nginx-extra');
  }
  if (profile.proxyFiles === 'caddy') files.push('caddy');
  if (panelId === 'coolify' || panelId === 'dokploy') files.push('traefik');
  return {
    overview: [t('deployment.save'), t('deployment.follow'), t('deployment.verify')],
    steps: [
      { title: t('deployment.save'), body: t('deployment.saveBody', { root: state.composeHostRoot }), files: files },
      { title: t('deployment.follow'), body: t('deployment.followBody') },
      { title: t('deployment.verify'), body: t(upgradeSession.legacy ? 'upgrade.verifyBody' : 'deployment.verifyBody') }
    ]
  };
}

var GUIDE_FILE_ACTIONS = {
  guard: { target: 'guard-env', filename: 'docker-guard.env', label: 'docker-guard.env' },
  deploy: { target: 'deploy-notes', filename: 'DEPLOY.md', label: 'DEPLOY.md' },
  traefik: { target: 'traefik', filename: 'myriad-traefik.yml', label: 'myriad-traefik.yml' },
  compose: { target: 'docker-compose', filename: 'docker-compose.yml', label: 'docker-compose.yml' },
  env: { target: 'env', filename: '.env', label: '.env' },
  nginx: { target: 'main-nginx', filename: '', labelKey: 'guide.file.nginx' },
  'nginx-extra': { target: 'extra-nginx', filename: '', labelKey: 'guide.file.nginxExtra' },
  caddy: { target: 'caddyfile', filename: 'Caddyfile', label: 'Caddyfile' }
};

function renderDoneGuide(panelId, ctx) {
  var guide = buildDoneGuide(panelId, ctx);
  var overviewEl = document.getElementById('cg-guide-overview');
  var listEl = document.getElementById('cg-guide-list');
  if (overviewEl) {
    overviewEl.style.setProperty('--cg-guide-cols', String(guide.overview.length || 5));
    overviewEl.innerHTML = '';
    guide.overview.forEach(function (label, index) {
      var item = document.createElement('li');
      var num = document.createElement('b');
      num.textContent = String(index + 1);
      var span = document.createElement('span');
      span.textContent = label;
      item.appendChild(num);
      item.appendChild(span);
      overviewEl.appendChild(item);
    });
  }
  if (!listEl) return;
  listEl.innerHTML = '';
  guide.steps.forEach(function (step, index) {
    var card = document.createElement('article');
    card.className = 'cg-guide-card';
    var header = document.createElement('header');
    var num = document.createElement('b');
    num.textContent = String(index + 2);
    var title = document.createElement('h2');
    title.textContent = step.title;
    header.appendChild(num);
    header.appendChild(title);
    card.appendChild(header);
    var body = document.createElement('p');
    body.textContent = step.body;
    card.appendChild(body);
    if (step.files && step.files.length) {
      var actions = document.createElement('div');
      actions.className = 'cg-guide-actions';
      step.files.forEach(function (key) {
        var spec = GUIDE_FILE_ACTIONS[key];
        if (!spec) return;
        var copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'btn-copy';
        copyBtn.setAttribute('data-target', spec.target);
        var fileLabel = spec.labelKey ? t(spec.labelKey) : spec.label;
        copyBtn.textContent = t('guide.copyFile', { label: fileLabel });
        var downBtn = document.createElement('button');
        downBtn.type = 'button';
        downBtn.className = 'btn-download';
        downBtn.setAttribute('data-target', spec.target);
        downBtn.setAttribute(
          'data-filename',
          spec.filename || ((key === 'nginx' ? ctx.domain : ctx.extraDomain) || fileLabel) + '.conf'
        );
        downBtn.textContent = t('common.download');
        actions.appendChild(copyBtn);
        actions.appendChild(downBtn);
      });
      card.appendChild(actions);
    }
    if (step.command) {
      var cmd = document.createElement('div');
      cmd.className = 'cg-guide-cmd';
      var code = document.createElement('code');
      code.textContent = step.command;
      var cmdBtn = document.createElement('button');
      cmdBtn.type = 'button';
      cmdBtn.className = 'btn-copy-field';
      cmdBtn.setAttribute('data-copy-text', step.command);
      cmdBtn.textContent = t('guide.copyCommand');
      cmd.appendChild(code);
      cmd.appendChild(cmdBtn);
      card.appendChild(cmd);
    }
    listEl.appendChild(card);
  });
}

/**
 * Bundled Postgres bind-mount 权限说明（与面板无关，宝塔文件管理创建目录时最易踩）。
 * 依据：官方 postgres 镜像 initdb 要求数据目录对容器内 postgres 系统用户可写；
 * postgres:*-alpine 的系统用户为 uid/gid 70（非 POSTGRES_USER 业务名）。
 */
function buildPgdataPermissionSection(isExternal) {
  if (isExternal) {
    return [
      '## 数据库权限（外置模式）',
      '',
      '`MYRIAD_DB_MODE=external` 时 compose **不含** postgres，不创建 `./pgdata`。',
      '权限问题请查外置库本身的用户/网络；backend 的 `DATABASE_URL` 须指向可达主机。'
    ].join('\n');
  }
  return [
    '## 数据库目录权限（bundled · 必读）',
    '',
    'Myriad 使用 **bind mount** `./pgdata:/var/lib/postgresql`（PG18+ 官方镜像要求挂到',
    '`/var/lib/postgresql` 而非旧版的 `/var/lib/postgresql/data`）。',
    '',
    '官方 `postgres:*-alpine` 容器内系统用户为 **uid 70 / gid 70**。',
    '若在面板「文件」里用 root 创建了 `pgdata`，常见报错：',
    '',
    '- `Permission denied` / `could not change permissions of directory`',
    '- `initdb: error: ... data directory ... has wrong ownership`',
    '- 容器反复重启、`pg_isready` 永不 healthy',
    '',
    '**首次启动前**在 compose 项目目录执行（宿主机）：',
    '',
    '```bash',
    'mkdir -p pgdata state backups',
    '# alpine 镜像：postgres 系统用户 = 70',
    'chown -R 70:70 pgdata',
    'chmod 700 pgdata',
    'chmod 600 .env',
    '```',
    '',
    '宝塔：可用 SSH 或「终端」执行；文件管理新建的文件夹默认常为 root 属主，**必须 chown**。',
    '不要把 `pgdata` 做成 Docker named volume（updater 快照依赖宿主目录 bind）。',
    '',
    '若已经用错误权限 init 失败：先 `docker compose down`，备份后清空空的 `pgdata`，',
    '再 `chown 70:70` 后重新 `up`（有数据时先备份再动）。'
  ].join('\n');
}

function buildPanelDeploySection(panelId, mainDomain, httpBind, httpPort, isExternal) {
  return PlatformGuides.buildPlatformGuide(panelId, {
    domain: mainDomain, httpBind: httpBind, httpPort: httpPort,
    composeHostRoot: state.composeHostRoot || '/opt/myriad',
    netMyriad: state.netMyriad || 'myriad-net', external: isExternal,
    storage: upgradeSession.legacy ? upgradeSession.legacy.storage : Storage.layout(),
    project: upgradeSession.legacy ? upgradeSession.legacy.project : 'myriad'
  });
}

// Bundled Postgres service (MYRIAD_DB_MODE=bundled). Omitted entirely for external mode.
var POSTGRES_SERVICE_TEMPLATE = `  postgres:
    image: postgres:{{DB_VERSION}}-alpine
    container_name: myriad-postgres
    deploy:
      resources:
        limits:
          cpus: '{{DB_CPU_LIMIT}}'
          memory: {{DB_MEM_LIMIT}}
        reservations:
          cpus: '0.5'
          memory: 512M
    environment:
      POSTGRES_DB: \${POSTGRES_DB}
      POSTGRES_USER: \${POSTGRES_USER}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
      POSTGRES_INITDB_ARGS: "-E UTF8 --locale=C --lc-collate=C --lc-ctype=C"
      POSTGRES_SHARED_BUFFERS: 512MB
      POSTGRES_EFFECTIVE_CACHE_SIZE: 1536MB
      POSTGRES_MAINTENANCE_WORK_MEM: 128MB
      POSTGRES_CHECKPOINT_COMPLETION_TARGET: 0.9
      POSTGRES_WAL_BUFFERS: 16MB
      POSTGRES_DEFAULT_STATISTICS_TARGET: 100
      POSTGRES_RANDOM_PAGE_COST: 1.1
      POSTGRES_EFFECTIVE_IO_CONCURRENCY: 200
      POSTGRES_WORK_MEM: 4MB
      POSTGRES_MIN_WAL_SIZE: 1GB
      POSTGRES_MAX_WAL_SIZE: 4GB
      POSTGRES_MAX_WORKER_PROCESSES: 4
      POSTGRES_MAX_PARALLEL_WORKERS_PER_GATHER: 2
      POSTGRES_MAX_PARALLEL_WORKERS: 4
      POSTGRES_MAX_PARALLEL_MAINTENANCE_WORKERS: 2
      TZ: Asia/Shanghai
    volumes:
      # bind only（updater 快照）；勿改 volume
      - \${MYRIAD_COMPOSE_HOST_ROOT:-.}/pgdata:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U \${POSTGRES_USER} -d \${POSTGRES_DB}"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 30s
    networks: [myriad-net]
    restart: unless-stopped
    security_opt: [no-new-privileges:true]
    read_only: false
    tmpfs: [/tmp, /run]
    logging:
      driver: "json-file"
      options: { max-size: "10m", max-file: "3" }

`;

var DOCKER_COMPOSE_TEMPLATE = `# Myriad
# nets: myriad-net | myriad-admin-net | myriad-docker-guard-net(internal){{EXTRA_NETWORK_HEADER}}
# MYRIAD_DB_MODE={{MYRIAD_DB_MODE}}
# {{COMPOSE_START_HINT}}

services:
{{POSTGRES_SERVICE}}  backend-volume-init:
    image: \${BACKEND_IMAGE:-docker.io/somekawahitomi/myriad-backend}:\${MYRIAD_TAG}
    container_name: myriad-backend-volume-init
    user: "0:0"
    environment:
      MYRIAD_VOLUME_INIT_ONLY: "true"
    volumes:
      - type: bind
        source: ./cache
        target: /app/cache
        bind: { create_host_path: false }
      - type: bind
        source: ./data
        target: /app/data
        bind: { create_host_path: false }
    network_mode: none
    restart: "no"
    security_opt: [no-new-privileges:true]
    read_only: true
    tmpfs: [/tmp]
    logging:
      driver: "json-file"
      options: { max-size: "10m", max-file: "3" }

  backend:
    image: \${BACKEND_IMAGE:-docker.io/somekawahitomi/myriad-backend}:\${MYRIAD_TAG}
    container_name: myriad-backend
    deploy:
      resources:
        limits:
          cpus: '{{BACKEND_CPU_LIMIT}}'
          memory: {{BACKEND_MEM_LIMIT}}
        reservations:
          cpus: '0.5'
          memory: 512M
    environment:
      MYRIAD_PROCESS_ROLE: web
      DATABASE_URL: \${DATABASE_URL}
      SERVER_HOST: 0.0.0.0
      SERVER_PORT: 1103
      DATA_DIR: /app/data
      CACHE_DIR: /app/cache
      # Only needed when no intact media can verify the old data volume.
      # Confirm the mounts and missing files before enabling for one upgrade.
      MYRIAD_ACCEPT_MISSING_MEDIA: \${MYRIAD_ACCEPT_MISSING_MEDIA:-0}
{{BACKEND_WORKER_PASSWORD_LINES}}      JWT_SECRET: \${JWT_SECRET}
      MYRIAD_SETUP_SECRET: \${MYRIAD_SETUP_SECRET:?Set MYRIAD_SETUP_SECRET in .env}
      ANALYTICS_SALT: \${ANALYTICS_SALT:-}
      TAPP_STORE_STATS_URL: \${TAPP_STORE_STATS_URL:-https://stats.store.myriad.you}
      TAPP_STORE_STATS_ENABLED: \${TAPP_STORE_STATS_ENABLED:-true}
      # The site measures its host's clock (SNTP, then HTTPS Date) and keeps real time itself.
      CLOCK_CHECK_ENABLED: \${CLOCK_CHECK_ENABLED:-true}
      CLOCK_CHECK_NTP_SERVERS: \${CLOCK_CHECK_NTP_SERVERS:-time.cloudflare.com,time.google.com,pool.ntp.org}
      CLOCK_CHECK_HTTPS_URLS: \${CLOCK_CHECK_HTTPS_URLS:-https://www.cloudflare.com,https://www.google.com}
      CLOCK_CHECK_THRESHOLD_SECS: \${CLOCK_CHECK_THRESHOLD_SECS:-60}
      TRUST_PROXY_HEADERS: "true"
      TRUST_PROXY_PEERS: \${TRUST_PROXY_PEERS:-127.0.0.0/8,::1,172.17.0.0/16,172.28.0.0/16}
      CORS_ORIGINS: \${CORS_ORIGINS:-http://localhost}
      CSP_CONNECT_SRC: \${CSP_CONNECT_SRC:-'self' https:}
      ENVIRONMENT: \${ENVIRONMENT:-production}
      FRONTEND_URL: \${FRONTEND_URL:-}
      BASE_URL: \${BASE_URL:-}
      RUST_LOG: \${RUST_LOG:-info}
      TZ: Asia/Shanghai
      MALLOC_ARENA_MAX: \${MALLOC_ARENA_MAX:-{{MALLOC_ARENA_MAX}}}
      MYRIAD_MEMORY_PROFILE: \${MYRIAD_MEMORY_PROFILE:-default}
      MYRIAD_UPDATER_URL: http://updater-gateway:1104
      UPDATER_GATEWAY_SECRET: \${UPDATER_GATEWAY_SECRET}
    depends_on:
{{BACKEND_DEPENDS_ON}}
    healthcheck:
      test: ["CMD", "wget", "--spider", "-q", "http://localhost:1103/health"]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 60s
    volumes:
      - type: bind
        source: ./cache
        target: /app/cache
        bind: { create_host_path: false }
      - type: bind
        source: ./data
        target: /app/data
        bind: { create_host_path: false }
{{DB_EXTRA_HOSTS}}    networks: [myriad-net, myriad-admin-net{{BACKEND_EXTRA_NETWORK_REF}}]
    restart: unless-stopped
    security_opt: [no-new-privileges:true]
    read_only: false
    tmpfs: [/tmp]
    # uid 1000；backend-volume-init 会先修复数据与缓存的写权限
    logging:
      driver: "json-file"
      options: { max-size: "10m", max-file: "3" }

  federation-worker:
    image: \${BACKEND_IMAGE:-docker.io/somekawahitomi/myriad-backend}:\${MYRIAD_TAG}
    container_name: myriad-federation-worker
    command: ["/app/myriad-federation-worker"]
    user: "1000:1000"
    deploy:
      resources:
        limits: { cpus: '0.5', memory: 512M, pids: 64 }
        reservations: { cpus: '0.1', memory: 64M }
    pids_limit: 64
    environment:
      MYRIAD_PROCESS_ROLE: federation-worker
      DATABASE_URL: {{FEDERATION_WORKER_DATABASE_URL}}
      SERVER_HOST: 0.0.0.0
      SERVER_PORT: 1103
      DATA_DIR: /app/data
      CACHE_DIR: /tmp/cache
      JWT_SECRET: \${JWT_SECRET}
      CORS_ORIGINS: \${CORS_ORIGINS:-http://localhost}
      ENVIRONMENT: \${ENVIRONMENT:-production}
      FRONTEND_URL: \${FRONTEND_URL:-}
      BASE_URL: \${BASE_URL:-}
      TRUST_PROXY_HEADERS: "true"
      TRUST_PROXY_PEERS: \${TRUST_PROXY_PEERS:-127.0.0.0/8,::1,172.17.0.0/16,172.28.0.0/16}
      RUST_LOG: \${RUST_LOG:-info}
    depends_on:
      backend: { condition: service_healthy }
    healthcheck:
      test: ["CMD", "/usr/bin/wget", "--spider", "-q", "http://localhost:1103/health"]
      interval: 15s
      timeout: 5s
      retries: 3
      start_period: 60s
    volumes:
      - type: bind
        source: ./data
        target: /app/data
        read_only: true
        bind: { create_host_path: false }
      - type: bind
        source: ./data/federation
        target: /app/data/federation
        bind: { create_host_path: false }
      - type: bind
        source: ./data/federation_media
        target: /app/data/federation_media
        bind: { create_host_path: false }
      - type: bind
        source: ./data/media
        target: /app/data/media
        bind: { create_host_path: false }
      - type: bind
        source: ./cache/images
        target: /tmp/cache/images
        bind: { create_host_path: false }
{{DB_EXTRA_HOSTS}}    networks: [myriad-net{{BACKEND_EXTRA_NETWORK_REF}}]
    # Geographic disablement exits 0; do not loop an idle worker.
    restart: on-failure
    security_opt: [no-new-privileges:true]
    cap_drop: [ALL]
    read_only: true
    tmpfs: ["/tmp:size=32m,mode=1777"]
    logging:
      driver: "json-file"
      options: { max-size: "10m", max-file: "3" }

  persona-worker:
    image: \${BACKEND_IMAGE:-docker.io/somekawahitomi/myriad-backend}:\${MYRIAD_TAG}
    container_name: myriad-persona-worker
    command: ["/app/myriad-persona-worker"]
    user: "1000:1000"
    deploy:
      resources:
        limits: { cpus: '1.0', memory: 1G, pids: 64 }
        reservations: { cpus: '0.1', memory: 64M }
    pids_limit: 64
    environment:
      MYRIAD_PROCESS_ROLE: persona-worker
      DATABASE_URL: {{PERSONA_WORKER_DATABASE_URL}}
      SERVER_HOST: 0.0.0.0
      SERVER_PORT: 1103
      DATA_DIR: /app/data
      CACHE_DIR: /app/cache
      JWT_SECRET: \${JWT_SECRET}
      CORS_ORIGINS: \${CORS_ORIGINS:-http://localhost}
      ENVIRONMENT: \${ENVIRONMENT:-production}
      FRONTEND_URL: \${FRONTEND_URL:-}
      BASE_URL: \${BASE_URL:-}
      TRUST_PROXY_HEADERS: "true"
      TRUST_PROXY_PEERS: \${TRUST_PROXY_PEERS:-127.0.0.0/8,::1,172.17.0.0/16,172.28.0.0/16}
      PERSONA_WEB_UPSTREAM: http://backend:1103
      MYRIAD_MCP_GATEWAY_URL: \${MYRIAD_MCP_GATEWAY_URL:-}
      MYRIAD_MCP_GATEWAY_TOKEN: \${MYRIAD_MCP_GATEWAY_TOKEN:-}
      RUST_LOG: \${RUST_LOG:-info}
    depends_on:
      backend: { condition: service_healthy }
    healthcheck:
      test: ["CMD", "/usr/bin/wget", "--spider", "-q", "http://localhost:1103/health"]
      interval: 15s
      timeout: 5s
      retries: 3
      start_period: 60s
    volumes:
      - type: bind
        source: ./data
        target: /app/data
        bind: { create_host_path: false }
      - type: bind
        source: ./cache
        target: /app/cache
        bind: { create_host_path: false }
{{DB_EXTRA_HOSTS}}    networks: [myriad-net{{BACKEND_EXTRA_NETWORK_REF}}]
    stop_grace_period: 45s
    restart: unless-stopped
    security_opt: [no-new-privileges:true]
    cap_drop: [ALL]
    read_only: true
    tmpfs: ["/tmp:size=32m,mode=1777"]
    logging:
      driver: "json-file"
      options: { max-size: "10m", max-file: "3" }

  frontend:
    image: \${FRONTEND_IMAGE:-docker.io/somekawahitomi/myriad-frontend}:\${MYRIAD_TAG}
    container_name: myriad-frontend
    deploy:
      resources:
        limits:
          cpus: '{{FRONTEND_CPU_LIMIT}}'
          memory: {{FRONTEND_MEM_LIMIT}}
        reservations:
          cpus: '0.25'
          memory: 256M
    environment:
      NODE_ENV: production
      TZ: Asia/Shanghai
      # Operator-only; never taken from the request. Same public fields as SEO.
      BRANDING_METADATA_URL: http://backend:1103/api/config/metadata
    depends_on:
      backend: { condition: service_healthy }
    healthcheck:
      test: ["CMD", "wget", "--spider", "-q", "http://127.0.0.1:1102"]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 30s
    networks: [myriad-net]
    restart: unless-stopped
    security_opt: [no-new-privileges:true]
    read_only: true
    tmpfs: [/tmp]
    logging:
      driver: "json-file"
      options: { max-size: "10m", max-file: "3" }

  # proxy: only public host port. SPA → frontend; persona prefixes → persona-worker;
  # federation HTTP/WS + AP → federation-worker; remaining /api, media, /blog, health, SEO → backend.
  # Outer TLS must whole-site reverse-proxy here — not /api-only. Preserve public Host
  # for ActivityPub HTTP Signatures. Bind stays HTTP_BIND_ADDRESS:HTTP_PORT (1Panel-friendly).
  proxy:
    image: \${PROXY_IMAGE:-docker.io/somekawahitomi/myriad-proxy}:\${PROXY_TAG}
    container_name: myriad-proxy
    ports:
      - "\${HTTP_BIND_ADDRESS:-127.0.0.1}:\${HTTP_PORT:-18080}:80"
    environment:
      PROXY_STATE_FILE: /state/maintenance.json
      PROXY_BACKEND_UPSTREAM: http://backend:1103
      PROXY_FEDERATION_UPSTREAM: http://federation-worker:1103
      PROXY_PERSONA_UPSTREAM: http://persona-worker:1103
      PROXY_FRONTEND_UPSTREAM: http://frontend:1102
      PROXY_UPDATER_UPSTREAM: http://updater:1101
      PROXY_TRUSTED_UPSTREAMS: \${PROXY_TRUSTED_UPSTREAMS:-}
      PROXY_ALLOW_DIRECT_UPDATER: \${PROXY_ALLOW_DIRECT_UPDATER:-false}
      TZ: Asia/Shanghai
    volumes:
      - \${MYRIAD_COMPOSE_HOST_ROOT:-.}/state:/state:ro
    networks: [myriad-net, myriad-admin-net]
    restart: unless-stopped
    security_opt: [no-new-privileges:true]
    read_only: true
    tmpfs: [/tmp]
    logging:
      driver: "json-file"
      options: { max-size: "10m", max-file: "3" }

  docker-guard:
    # Writes ./guard-policy/docker-guard.env on first start.
    # Trusted handoffs select the exact digest via process-only MYRIAD_TCB_GUARD_IMAGE;
    # an ordinary host rebuild falls back to UPDATER_TAG.
    image: \${MYRIAD_TCB_GUARD_IMAGE:-\${UPDATER_IMAGE:-docker.io/somekawahitomi/myriad-updater}:\${UPDATER_TAG:?Set UPDATER_TAG to a release or dev tag}}
    container_name: myriad-docker-guard
    entrypoint: ["/bin/sh", "-c"]
    command:
      - |
        set -eu
        if [ ! -f /guard-policy/docker-guard.env ]; then umask 077; fi
        exec /usr/bin/tini -- /usr/local/bin/myriad-docker-guard
    environment:
      COMPOSE_PROJECT_NAME: \${GUARD_COMPOSE_PROJECT_NAME:-myriad}
      MYRIAD_DOCKER_NETWORK: \${GUARD_MYRIAD_DOCKER_NETWORK:-myriad-net}
      MYRIAD_ADMIN_NETWORK: \${GUARD_MYRIAD_ADMIN_NETWORK:-myriad-admin-net}
      MYRIAD_DOCKER_GUARD_NETWORK: \${GUARD_MYRIAD_DOCKER_GUARD_NETWORK:-myriad-docker-guard-net}
{{GUARD_EXTRA_NETWORK_LINE}}      DOCKER_GUARD_COMPOSE_DIR: /host/compose
      DOCKER_GUARD_STATE_DIR: /host/state
      DOCKER_GUARD_EXPECTED_IMAGE: \${MYRIAD_TCB_GUARD_IMAGE:-\${UPDATER_IMAGE:-docker.io/somekawahitomi/myriad-updater}:\${UPDATER_TAG:?Set UPDATER_TAG to a release or dev tag}}
      DOCKER_GUARD_HOST_POLICY_PATH: /guard-policy/docker-guard.env
      DOCKER_GUARD_SELF_UPDATE_TOKEN: \${GUARD_SELF_UPDATE_TOKEN:?Host Guard self-update token is required}
      RUST_LOG: \${DOCKER_GUARD_LOG:-info}
      TZ: Asia/Shanghai
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - type: bind
        source: \${MYRIAD_COMPOSE_HOST_ROOT:-.}
        target: /host/compose
        read_only: true
      - type: bind
        source: \${MYRIAD_COMPOSE_HOST_ROOT:-.}/state
        target: /host/state
      - type: bind
        source: \${MYRIAD_COMPOSE_HOST_ROOT:-.}/guard-policy
        target: /guard-policy
    networks: [myriad-docker-guard-net]
    restart: unless-stopped
    security_opt: [no-new-privileges:true]
    read_only: true
    tmpfs: [/tmp, /run]
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://localhost:2375/_ping"]
      interval: 10s
      timeout: 5s
      retries: 5
    logging:
      driver: "json-file"
      options: { max-size: "10m", max-file: "3" }

  updater:
    image: \${MYRIAD_TCB_UPDATER_IMAGE:-\${UPDATER_IMAGE:-docker.io/somekawahitomi/myriad-updater}:\${UPDATER_TAG:?Set UPDATER_TAG to a release or dev tag}}
    container_name: myriad-updater
    environment:
      UPDATE_TOKEN: \${UPDATE_TOKEN}
      CHANNEL: \${CHANNEL:-stable}
      GITHUB_TOKEN: \${GITHUB_TOKEN:-}
      REGISTRY_MIRROR: \${REGISTRY_MIRROR:-}
      MYRIAD_GITHUB_REPO: \${MYRIAD_GITHUB_REPO:-Myriad-You/Myriad}
      CHECK_INTERVAL_SECS: \${CHECK_INTERVAL_SECS:-3600}
      UPDATER_STATE_DIR: /host/compose/state
      UPDATER_ENV_FILE: /host/compose/.env
{{UPDATER_PGDATA_LINE}}      UPDATER_COMPOSE_DIR: /host/compose
      DOCKER_HOST: tcp://docker-guard:2375
      DOCKER_GUARD_SELF_UPDATE_TOKEN: \${GUARD_SELF_UPDATE_TOKEN:?Host Guard self-update token is required}
      UPDATER_GUARD_ENV_FILE: /run/secrets/docker-guard.env
      COSIGN_VERIFY: \${COSIGN_VERIFY:-strict}
      UPDATER_ALLOW_INSECURE_COSIGN: \${UPDATER_ALLOW_INSECURE_COSIGN:-}
      COSIGN_INSECURE_OK: \${COSIGN_INSECURE_OK:-}
      COMPOSE_PROJECT_NAME: \${COMPOSE_PROJECT_NAME:-myriad}
      MYRIAD_DOCKER_NETWORK: \${MYRIAD_DOCKER_NETWORK:-myriad-net}
      # Identity is baked into the image (Dockerfile ENV). Do not overlay
      # UPDATER_TAG as MYRIAD_VERSION; it only selects the deployment image.
      TZ: Asia/Shanghai
    volumes:
      # The deployment root is writable: the updater rewrites compose.yml in
      # place during an update (and backs it up first). Guard still vets the
      # resulting compose before it is applied.
      - type: bind
        source: \${MYRIAD_COMPOSE_HOST_ROOT:-.}
        target: /host/compose
      - type: bind
        source: \${MYRIAD_COMPOSE_HOST_ROOT:-.}/.env
        target: /host/compose/.env
      - type: bind
        source: \${MYRIAD_COMPOSE_HOST_ROOT:-.}/state
        target: /host/compose/state
{{UPDATER_PGDATA_VOLUME}}      - type: bind
        source: \${MYRIAD_COMPOSE_HOST_ROOT:-.}/guard-policy
        target: /run/secrets
        read_only: true
    networks: [myriad-admin-net, myriad-docker-guard-net]
    depends_on:
      docker-guard: { condition: service_healthy }
    restart: unless-stopped
    security_opt: [no-new-privileges:true]
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://localhost:1101/healthz"]
      interval: 5s
      timeout: 3s
      retries: 20
      start_period: 5s
    logging:
      driver: "json-file"
      options: { max-size: "10m", max-file: "3" }

  updater-gateway:
    image: \${MYRIAD_TCB_GATEWAY_IMAGE:-\${UPDATER_IMAGE:-docker.io/somekawahitomi/myriad-updater}:\${UPDATER_TAG:?Set UPDATER_TAG to a release or dev tag}}
    container_name: myriad-updater-gateway
    entrypoint: ["/usr/bin/tini", "--", "/usr/local/bin/myriad-updater-gateway"]
    environment:
      UPDATE_TOKEN: \${UPDATE_TOKEN}
      UPDATER_GATEWAY_SECRET: \${UPDATER_GATEWAY_SECRET}
      UPDATER_UPSTREAM: http://updater:1101
      GATEWAY_LISTEN: 0.0.0.0:1104
      TZ: Asia/Shanghai
    networks: [myriad-admin-net]
    depends_on:
      - updater
    restart: unless-stopped
    security_opt: [no-new-privileges:true]
    read_only: true
    tmpfs: [/tmp, /run]
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://localhost:1104/healthz"]
      interval: 5s
      timeout: 3s
      retries: 20
      start_period: 5s
    logging:
      driver: "json-file"
      options: { max-size: "10m", max-file: "3" }

networks:
  myriad-net:
    name: \${MYRIAD_DOCKER_NETWORK:-myriad-net}
    driver: bridge
    ipam:
      config:
        - subnet: 172.28.0.0/16
  myriad-admin-net:
    name: \${MYRIAD_ADMIN_NETWORK:-myriad-admin-net}
    driver: bridge
  myriad-docker-guard-net:
    name: \${MYRIAD_DOCKER_GUARD_NETWORK:-myriad-docker-guard-net}
    driver: bridge
    internal: true
{{EXTRA_NETWORK_DECL}}`;

var ENV_TEMPLATE = `# Myriad .env — chmod 600，勿提交 Git
# 禁止 :latest

MYRIAD_TAG={{MYRIAD_TAG}}
# Normally verified missing legacy media is handled automatically. If all
# media is missing, check mounts first, enable for one upgrade, then reset.
MYRIAD_ACCEPT_MISSING_MEDIA=0
# PROXY_TAG is separate from MYRIAD_TAG — bump when proxy gains AP routing / federation fixes
PROXY_TAG={{PROXY_TAG}}
# Shared deployment target for Guard, updater and updater-gateway.
UPDATER_TAG={{UPDATER_TAG}}
BACKEND_IMAGE=docker.io/somekawahitomi/myriad-backend
FRONTEND_IMAGE=docker.io/somekawahitomi/myriad-frontend
# PROXY_IMAGE=docker.io/somekawahitomi/myriad-proxy
# UPDATER_IMAGE=docker.io/somekawahitomi/myriad-updater
COMPOSE_PROJECT_NAME=myriad
MYRIAD_DOCKER_NETWORK={{MYRIAD_DOCKER_NETWORK}}
MYRIAD_ADMIN_NETWORK={{MYRIAD_ADMIN_NETWORK}}
MYRIAD_DOCKER_GUARD_NETWORK={{MYRIAD_DOCKER_GUARD_NETWORK}}
{{BACKEND_EXTRA_NETWORK_LINE}}
MYRIAD_COMPOSE_HOST_ROOT={{MYRIAD_COMPOSE_HOST_ROOT}}
MYRIAD_GUARD_ENV_FILE={{MYRIAD_GUARD_ENV_FILE}}
# Digest records for verification/recovery; never override the deployment tag.
DOCKER_GUARD_IMAGE={{DOCKER_GUARD_IMAGE}}
UPDATER_IMAGE_REF={{UPDATER_IMAGE_REF}}
GUARD_SELF_UPDATE_TOKEN={{GUARD_SELF_UPDATE_TOKEN}}
GUARD_COMPOSE_PROJECT_NAME=myriad
GUARD_MYRIAD_DOCKER_NETWORK={{MYRIAD_DOCKER_NETWORK}}
GUARD_MYRIAD_ADMIN_NETWORK={{MYRIAD_ADMIN_NETWORK}}
GUARD_MYRIAD_DOCKER_GUARD_NETWORK={{MYRIAD_DOCKER_GUARD_NETWORK}}

UPDATE_TOKEN={{UPDATE_TOKEN}}
UPDATER_GATEWAY_SECRET={{UPDATER_GATEWAY_SECRET}}

CHANNEL={{CHANNEL}}
UPDATE_MODE=release
# GITHUB_TOKEN=
# REGISTRY_MIRROR=
MYRIAD_GITHUB_REPO=Myriad-You/Myriad
CHECK_INTERVAL_SECS=3600

HTTP_BIND_ADDRESS={{HTTP_BIND_ADDRESS}}
HTTP_PORT={{HTTP_PORT}}
# PROXY_TRUSTED_UPSTREAMS: empty trusts no forwarded headers (outer panel/Nginx
# must be listed explicitly). Never set 0.0.0.0/0.
# PROXY_TRUSTED_UPSTREAMS=
# TRUST_PROXY_PEERS=127.0.0.0/8,::1,172.17.0.0/16,172.28.0.0/16
PROXY_ALLOW_DIRECT_UPDATER=false

COSIGN_VERIFY={{COSIGN_VERIFY}}
{{COSIGN_INSECURE_HINT}}
# saver = 小主机内存节约（收紧缓存/连接池）；default = 均衡
MYRIAD_MEMORY_PROFILE={{MYRIAD_MEMORY_PROFILE}}

# MYRIAD_DB_MODE=bundled|external — external: no compose postgres; updater skips pgdata snapshots
MYRIAD_DB_MODE={{MYRIAD_DB_MODE}}
{{POSTGRES_ENV_BLOCK}}DATABASE_URL={{DATABASE_URL}}
# Worker logins: distinct URL-safe secrets. Web provisions reserved roles after
# migrations. Workers never receive POSTGRES_PASSWORD.
PERSONA_DB_PASSWORD={{PERSONA_DB_PASSWORD}}
FEDERATION_DB_PASSWORD={{FEDERATION_DB_PASSWORD}}
{{WORKER_DATABASE_URL_BLOCK}}JWT_SECRET={{JWT_SECRET}}
# First-owner claim passphrase. The setup wizard asks for this when creating the site owner.
MYRIAD_SETUP_SECRET={{MYRIAD_SETUP_SECRET}}
# Visitor-hash salt (openssl rand -hex 32). Auto-filled; do not reuse JWT_SECRET.
ANALYTICS_SALT={{ANALYTICS_SALT}}
TAPP_STORE_STATS_URL=https://stats.store.myriad.you
TAPP_STORE_STATS_ENABLED=true
# The site measures its host's clock and keeps real time itself.
# CLOCK_CHECK_ENABLED=true
# CLOCK_CHECK_THRESHOLD_SECS=60

CORS_ORIGINS={{CORS_ORIGINS}}
# BASE_URL / FRONTEND_URL = public HTTPS origin (required for federation Actor URLs)
BASE_URL=https://{{MAIN_DOMAIN}}
FRONTEND_URL=https://{{MAIN_DOMAIN}}
# 站点公网 origin 仍写 BASE_URL（改域名时适配 FRONTEND_URL / CORS_ORIGINS）。
# AI / 平台密钥 / 出站 HTTP 代理 / Gemini·GitHub API 镜像走 /config → 高级，落库。
# 不写入 PROXY_ENABLED / PROXY_URL / PROXY_BYPASS / GEMINI_BASE_URL / GITHUB_API_BASE_URL。
# 升级时旧 .env 若仍有这些键，backend 会忽略。管理台保存不再双写它们。
MALLOC_ARENA_MAX={{MALLOC_ARENA_MAX}}
# RUST_LOG=info
`;

	var GUARD_ENV_TEMPLATE = `# Save as guard-policy/docker-guard.env alongside docker-compose.yml and .env.
DOCKER_GUARD_IMAGE={{DOCKER_GUARD_IMAGE}}
GUARD_SELF_UPDATE_TOKEN={{GUARD_SELF_UPDATE_TOKEN}}
GUARD_COMPOSE_PROJECT_NAME=myriad
GUARD_MYRIAD_DOCKER_NETWORK={{MYRIAD_DOCKER_NETWORK}}
GUARD_MYRIAD_ADMIN_NETWORK={{MYRIAD_ADMIN_NETWORK}}
GUARD_MYRIAD_DOCKER_GUARD_NETWORK={{MYRIAD_DOCKER_GUARD_NETWORK}}
MYRIAD_GUARD_ENV_FILE={{MYRIAD_GUARD_ENV_FILE}}
`;

// Whole-site reverse proxy to Myriad proxy (NOT /api-only). Federation paths that
// MUST reach proxy: /.well-known/webfinger, /.well-known/nodeinfo, /nodeinfo/2.1,
// /inbox, /users/, /media/assets/, /activities/ /notes/ /reports/ /tapps/
// /library/ /phantasi/articles/, plus /api/* (federation WS under
// /api/federation/*/ws).
var DEFAULT_NGINX_TEMPLATE = `server {
    listen 80;
    server_name {{MAIN_DOMAIN}};

    index index.php index.html index.htm default.php default.htm default.html;
    access_log {{ACCESS_LOG}};
    error_log {{ERROR_LOG}};

    # {{ACME_COMMENT}}
    location ^~ /.well-known/acme-challenge/ {
        root {{ACME_ROOT}};
        allow all;
    }

    # Whole-site → Myriad proxy (SPA + /api + federation). Do NOT proxy only /api.
    # Must reach proxy: /.well-known/webfinger, /.well-known/nodeinfo, /nodeinfo/2.1,
    # /inbox, /users/, /media/assets/, /phantasi/articles/, /api/* (incl. WS).
    # Preserve Host for HTTP Signatures.
    location / {
        proxy_pass http://127.0.0.1:{{HTTP_PORT}};

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        proxy_connect_timeout 300s;
        proxy_send_timeout 300s;
        proxy_read_timeout 3600s;

        proxy_buffering off;
        client_max_body_size 130M;
    }

    location = /healthz {
        proxy_pass http://127.0.0.1:{{HTTP_PORT}}/healthz;
        access_log off;
    }

    # Block dangerous extensions under .well-known; do NOT block webfinger/nodeinfo.
    if ( $uri ~ "^/\\.well-known/.*\\.(php|jsp|py|js|css|lua|ts|go|zip|tar\\.gz|rar|7z|sql|bak)$" ) {
        return 403;
    }
    root {{SITE_ROOT}};
    error_page 404 /404.html;
}
`;

var DEFAULT_EXTRA_NGINX_TEMPLATE = `server {
    listen 80;
    server_name {{EXTRA_DOMAIN}};

    index index.php index.html index.htm default.php default.htm default.html;
    access_log {{EXTRA_ACCESS_LOG}};
    error_log {{EXTRA_ERROR_LOG}};

    # {{ACME_COMMENT}}
    location ^~ /.well-known/acme-challenge/ {
        root {{EXTRA_ACME_ROOT}};
        allow all;
    }

    # Whole-site → Myriad proxy (SPA + /api + federation). Do NOT proxy only /api.
    # Must reach proxy: /.well-known/webfinger, /.well-known/nodeinfo, /nodeinfo/2.1,
    # /inbox, /users/, /media/assets/, /phantasi/articles/, /api/* (incl. WS).
    # Preserve Host for HTTP Signatures.
    location / {
        proxy_pass http://127.0.0.1:{{HTTP_PORT}};

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        proxy_connect_timeout 300s;
        proxy_send_timeout 300s;
        proxy_read_timeout 3600s;

        proxy_buffering off;
        client_max_body_size 130M;
    }

    # Block dangerous extensions under .well-known; do NOT block webfinger/nodeinfo.
    if ( $uri ~ "^/\\.well-known/.*\\.(php|jsp|py|js|css|lua|ts|go|zip|tar\\.gz|rar|7z|sql|bak)$" ) {
        return 403;
    }
    root {{EXTRA_SITE_ROOT}};
    error_page 404 /404.html;
}
`;

var CADDYFILE_TEMPLATE = `{{MAIN_DOMAIN}} {
	encode gzip zstd
	reverse_proxy {{HTTP_BIND_ADDRESS}}:{{HTTP_PORT}}
}
{{EXTRA_CADDY_BLOCK}}`;

// 部署说明（生成结果中的文本卡片）；{{PANEL_DEPLOY_SECTION}} 按面板填充
var DEPLOY_NOTES_TEMPLATE = `# Myriad 部署

同目录：\`docker-compose.yml\` + \`.env\`（\`chmod 600\`，勿提交）。
将生成的 \`docker-guard.env\` 放到部署目录的 \`guard-policy/docker-guard.env\`；与 \`.env\` 保持一致。

面板适配：\`{{PANEL_LABEL}}\` · 数据库模式：\`MYRIAD_DB_MODE={{MYRIAD_DB_MODE}}\`（bundled=内置 Postgres；external=外置）。

## 网络

| 网络 | 成员 |
|------|------|
| myriad-net | {{DEPLOY_NET_MEMBERS}} |
| myriad-admin-net | backend, updater, updater-gateway, proxy |
| myriad-docker-guard-net (internal) | updater, docker-guard |

\`backend-volume-init\` 使用 \`network_mode: none\`；仅 proxy 开宿主端口。
\`federation-worker\` / \`persona-worker\` 与 backend 同一镜像，固定限额；挂业务网络；使用 Docker 外置数据库时，与 backend 一起加入附加数据库网络（Compose 内键名为 \`myriad-backend-ext\`，实际 Docker 名称可自定义）。worker 不加入管理网络。

## 联邦 / Federation

- \`BASE_URL\` / \`FRONTEND_URL\` = 公网 HTTPS 源站（如 \`https://{{MAIN_DOMAIN}}\`），用于 Actor URL；联邦必填。
- 外层 Nginx/Caddy 必须 **整站** 反代到 Myriad proxy（\`HTTP_BIND_ADDRESS:HTTP_PORT\`），**请勿仅反代 /api**。
- proxy 再分：persona 前缀 → \`persona-worker\`；联邦 HTTP/WS / AP → \`federation-worker\`；其余 \`/api\`、媒体、\`/blog\`、health、SEO → web。
- 博客在 \`/blog\` 与 \`/blog/*\`，由 backend 直接输出页面，同样走整站反代；RSS 是 \`/api/phantasi/notes.xml\`。从 v0.6.x 升级后，旧的 \`/journal\` 链接会失效，不会自动跳转。
- 关闸时 \`federation-worker\` 以退出码 0 结束（\`restart: on-failure\` 不空转）。生产公网对已退出 worker 是 proxy **502**，不是 web 404。
- 以下路径必须到达 proxy：
  - \`/.well-known/webfinger\`
  - \`/.well-known/nodeinfo\`
  - \`/nodeinfo/2.1\`
  - \`/inbox\`
  - \`/users/\`
  - \`/media/assets/\`
  - \`/activities/\` \`/notes/\` \`/reports/\` \`/tapps/\` \`/library/\` \`/phantasi/articles/\`（对象解引用前缀）
  - \`/api/*\`（含联邦 WebSocket \`/api/federation/*/ws\`）
- ACME：\`/.well-known/acme-challenge/\` 由外层 Nginx 本地提供；其余 \`.well-known\` 仍走 proxy。
- 冒烟（期望 JSON，不是 HTML）：

\`\`\`bash
curl -sS "https://{{MAIN_DOMAIN}}/.well-known/webfinger?resource=acct:USER@{{MAIN_DOMAIN}}" | head -c 200
curl -sS "https://{{MAIN_DOMAIN}}/.well-known/nodeinfo" | head -c 200
\`\`\`

## 配置归属

编排只写进程基础设施：数据库连接、JWT、公网 origin / CORS、镜像 tag、安装暗号、worker 库口令。
YouTube / OpenXBL / PSN、出站 HTTP 代理（\`PROXY_ENABLED\` / \`PROXY_URL\` / \`PROXY_BYPASS\`）、Gemini / GitHub API 镜像走 \`/config\` → 高级，落库。
生成器不写入这些键。升级时若旧 \`.env\` 仍有它们，backend 会忽略。
管理台保存只双写 \`BASE_URL\`（改公网 origin 时同时改 \`FRONTEND_URL\` / \`CORS_ORIGINS\`）。
\`PUBLIC_API_URL\` 是前端构建戳，运行时镜像不读。

{{DEPLOY_WORKER_DB_SECTION}}
{{PANEL_DEPLOY_SECTION}}

## 启动（命令行等价）

\`\`\`bash
{{DEPLOY_MKDIR}}
chmod 600 .env
docker compose --env-file .env pull
docker compose --env-file .env up -d
\`\`\`

\`backend-volume-init\` 会在 backend 启动前修复数据与缓存的属主和写权限；无需手工 chown。

首次打开站点会进入安装向导。创建所有者时必须填写 **安装暗号**（\`.env\` 里的 \`MYRIAD_SETUP_SECRET\`）。也可以打开 \`https://{{MAIN_DOMAIN}}/#setup_secret=…\`，向导会自动填入。能读到这份配置或链接的人才能当站长。

若在 Myriad 仓库目录部署：\`bash scripts/extra/deploy.sh up\`。面板部署请按上方所选平台的说明使用同一物理目录。

## HTTPS

https://{{MAIN_DOMAIN}} → \`{{HTTP_BIND_ADDRESS}}:{{HTTP_PORT}}\`（整站反代）

## 更新

设置 → 关于 → 更新管理 · \`{{CHANNEL}}\` · cosign \`{{COSIGN_VERIFY}}\`

proxy 有 AP 路由变更时需单独 bump \`PROXY_TAG\`（与 \`MYRIAD_TAG\` 独立）。

v0.3.29+ 的 Guard 不再读取 \`DOCKER_GUARD_ALLOWED_IMAGES\`。生成的 \`.env\` 已含用于核验与恢复的 \`DOCKER_GUARD_IMAGE\` 摘要记录与 \`GUARD_SELF_UPDATE_TOKEN\`；将生成的策略文件保存为 \`guard-policy/docker-guard.env\` 后启动。

{{DEPLOY_DATA_SECTION}}

## 救援

\`\`\`bash
docker exec myriad-updater myriad-rescue status
docker exec myriad-updater myriad-rescue exit-maintenance --force
\`\`\`

临时直连：\`PROXY_ALLOW_DIRECT_UPDATER=true\`。

## 版本

MYRIAD_TAG={{MYRIAD_TAG}} · PROXY_TAG={{PROXY_TAG}} · UPDATER_TAG={{UPDATER_TAG}}  
禁止 \`:latest\`。Guard、updater、updater-gateway 共用 \`UPDATER_IMAGE:UPDATER_TAG\` 作为部署目标；修改 tag 后重建三个容器即可切换版本。摘要记录仅用于核验与恢复，不覆盖部署目标；实际版本以镜像内置版本为准。

## 生成后自检（务必）

\`\`\`bash
# Compose 语法
docker compose -f docker-compose.yml --env-file .env config >/dev/null

# 外层 Nginx（路径按面板调整）
nginx -t
# 或：docker exec <nginx容器> nginx -t
\`\`\`

本工具的 Nginx 改写是启发式解析（引号/注释/大括号），**不能替代** \`nginx -t\`。
`;

// ========================================
// 工具函数
// ========================================

// 生成 URL/连接串安全的随机串（避免 DATABASE_URL 被特殊字符破坏）
function generateSecret(length) {
  var charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  var out = '';
  var array = new Uint8Array(length);
  crypto.getRandomValues(array);
  for (var i = 0; i < length; i++) {
    out += charset[array[i] % charset.length];
  }
  return out;
}

// UPDATE_TOKEN / UPDATER_GATEWAY_SECRET：URL-safe 风格（对齐 deploy.sh）
function generateUpdateToken() {
  var charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  var out = '';
  var array = new Uint8Array(48);
  crypto.getRandomValues(array);
  for (var i = 0; i < 48; i++) {
    out += charset[array[i] % charset.length];
  }
  return out;
}

function generateUpdaterGatewaySecret() {
  return generateUpdateToken();
}

function generateJwtSecret() {
  return generateSecret(64);
}

function generatePassword() {
  return generateSecret(40);
}

function generateSetupSecret() {
  return generateSecret(48);
}

function generateHex(bytes) {
  var array = new Uint8Array(bytes);
  crypto.getRandomValues(array);
  var out = '';
  for (var i = 0; i < array.length; i++) {
    var hex = array[i].toString(16);
    out += hex.length === 1 ? '0' + hex : hex;
  }
  return out;
}

// ========================================
// 安全：dotenv token / 内存 / PG / 上传限制
// ========================================

/** 直接写入未加引号 .env 的密钥：仅 [A-Za-z0-9_-]，≥32，禁 CR/LF/NUL/#/=/空白 */
var DOTENV_TOKEN_RE = /^[A-Za-z0-9_-]{32,512}$/;
var NGINX_UPLOAD_MAX_BYTES = 512 * 1024;
var PG_VERSION_MIN = 18;
var PG_VERSION_MAX = 18;
var MEM_MIN_BYTES = 16 * 1024 * 1024;       // 16MiB
var MEM_MAX_BYTES = 256 * 1024 * 1024 * 1024; // 256GiB
var EXPECTED_ENV_KEYS_BASE = [
  'MYRIAD_TAG', 'PROXY_TAG', 'UPDATER_TAG', 'BACKEND_IMAGE', 'FRONTEND_IMAGE',
  'COMPOSE_PROJECT_NAME', 'UPDATE_TOKEN', 'UPDATER_GATEWAY_SECRET', 'CHANNEL',
  'UPDATE_MODE', 'MYRIAD_GITHUB_REPO', 'CHECK_INTERVAL_SECS',
  'HTTP_BIND_ADDRESS', 'HTTP_PORT', 'PROXY_ALLOW_DIRECT_UPDATER',
  'COSIGN_VERIFY', 'MYRIAD_MEMORY_PROFILE', 'MALLOC_ARENA_MAX', 'MYRIAD_DB_MODE', 'DATABASE_URL',
  'PERSONA_DB_PASSWORD', 'FEDERATION_DB_PASSWORD', 'JWT_SECRET',
  'MYRIAD_SETUP_SECRET', 'ANALYTICS_SALT', 'TAPP_STORE_STATS_URL',
  'TAPP_STORE_STATS_ENABLED', 'CORS_ORIGINS', 'BASE_URL', 'FRONTEND_URL',
  'MYRIAD_COMPOSE_HOST_ROOT', 'MYRIAD_GUARD_ENV_FILE', 'DOCKER_GUARD_IMAGE',
  'UPDATER_IMAGE_REF', 'GUARD_SELF_UPDATE_TOKEN', 'GUARD_COMPOSE_PROJECT_NAME',
  'GUARD_MYRIAD_DOCKER_NETWORK', 'GUARD_MYRIAD_ADMIN_NETWORK',
  'GUARD_MYRIAD_DOCKER_GUARD_NETWORK'
];

var GUARD_IMAGE_RE = /^docker\.io\/somekawahitomi\/myriad-updater@sha256:[0-9a-f]{64}$/;

function isSafeDotenvToken(value) {
  if (typeof value !== 'string') return false;
  if (/[\r\n\0]/.test(value)) return false;
  return DOTENV_TOKEN_RE.test(value);
}

function requireSafeDotenvToken(value, label) {
  if (!isSafeDotenvToken(value)) {
    throw new Error(
      (label || '密钥') +
      ' 必须是 32–512 位，且只能含 A-Za-z0-9_-（禁止换行、空格、#、= 等，避免 .env 注入）'
    );
  }
  return value;
}

/**
 * 严格 dotenv 行解析（无引号 KEY=VALUE）。拒绝 CR/LF/NUL、重复键、非法键名。
 * @returns {{ map: Record<string,string>, keys: string[] }}
 */
function parseDotenvStrict(text) {
  var map = {};
  var keys = [];
  var lines = String(text == null ? '' : text).split('\n');
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (line.indexOf('\r') !== -1 || line.indexOf('\0') !== -1) {
      throw new Error('.env 第 ' + (i + 1) + ' 行含 CR/NUL，已拒绝');
    }
    if (!line || /^\s*$/.test(line) || /^\s*#/.test(line)) continue;
    var eq = line.indexOf('=');
    if (eq <= 0) {
      throw new Error('.env 第 ' + (i + 1) + ' 行不是 KEY=VALUE');
    }
    var key = line.slice(0, eq);
    var val = line.slice(eq + 1);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw new Error('.env 非法键名: ' + key);
    }
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      throw new Error('.env 重复键: ' + key + '（可能被注入）');
    }
    if (/[\r\n\0]/.test(val)) {
      throw new Error('.env 键 ' + key + ' 的值含换行/NUL');
    }
    map[key] = val;
    keys.push(key);
  }
  return { map: map, keys: keys };
}

/**
 * 生成后自检：密钥未注入多行、期望键齐全、PROXY_ALLOW 等关键项未被篡改。
 */
function validateGeneratedEnv(envText, secrets, opts) {
  opts = opts || {};
  var parsed = parseDotenvStrict(envText);
  var requiredSecrets = ['JWT_SECRET', 'UPDATE_TOKEN', 'UPDATER_GATEWAY_SECRET', 'MYRIAD_SETUP_SECRET'];
  for (var i = 0; i < requiredSecrets.length; i++) {
    var k = requiredSecrets[i];
    if (parsed.map[k] !== secrets[k]) {
      throw new Error(k + ' 写入 .env 后与输入不一致（疑似注入或转义错误）');
    }
    requireSafeDotenvToken(parsed.map[k], k);
  }
  if (parsed.map.PROXY_ALLOW_DIRECT_UPDATER !== 'false') {
    throw new Error('PROXY_ALLOW_DIRECT_UPDATER 必须为 false（生成器固定值）');
  }
  if (parsed.map.MYRIAD_MEMORY_PROFILE !== 'saver' && parsed.map.MYRIAD_MEMORY_PROFILE !== 'default') {
    throw new Error('MYRIAD_MEMORY_PROFILE 必须是 saver 或 default');
  }
  if (parsed.map.MALLOC_ARENA_MAX !== '2' && parsed.map.MALLOC_ARENA_MAX !== '4' && parsed.map.MALLOC_ARENA_MAX !== '8') {
    throw new Error('MALLOC_ARENA_MAX 必须是 2、4 或 8');
  }
  if (!GUARD_IMAGE_RE.test(parsed.map.DOCKER_GUARD_IMAGE || '')) {
    throw new Error('DOCKER_GUARD_IMAGE 必须是 docker.io/somekawahitomi/myriad-updater@sha256:<64hex>');
  }
  if (parsed.map.UPDATER_IMAGE_REF !== parsed.map.DOCKER_GUARD_IMAGE) {
    throw new Error('UPDATER_IMAGE_REF 必须与 DOCKER_GUARD_IMAGE 相同');
  }
  if (parsed.map.MYRIAD_GUARD_ENV_FILE !== 'guard-policy/docker-guard.env') {
    throw new Error('MYRIAD_GUARD_ENV_FILE 必须是 guard-policy/docker-guard.env');
  }
  if (secrets.GUARD_SELF_UPDATE_TOKEN && parsed.map.GUARD_SELF_UPDATE_TOKEN !== secrets.GUARD_SELF_UPDATE_TOKEN) {
    throw new Error('GUARD_SELF_UPDATE_TOKEN 写入 .env 后与输入不一致');
  }
  requireSafeDotenvToken(parsed.map.GUARD_SELF_UPDATE_TOKEN, 'GUARD_SELF_UPDATE_TOKEN');
  if (secrets.ANALYTICS_SALT && parsed.map.ANALYTICS_SALT !== secrets.ANALYTICS_SALT) {
    throw new Error('ANALYTICS_SALT 写入 .env 后与输入不一致');
  }
  requireSafeDotenvToken(parsed.map.ANALYTICS_SALT, 'ANALYTICS_SALT');
  if (secrets.PERSONA_DB_PASSWORD && parsed.map.PERSONA_DB_PASSWORD !== secrets.PERSONA_DB_PASSWORD) {
    throw new Error('PERSONA_DB_PASSWORD 写入 .env 后与输入不一致');
  }
  requireSafeDotenvToken(parsed.map.PERSONA_DB_PASSWORD, 'PERSONA_DB_PASSWORD');
  if (secrets.FEDERATION_DB_PASSWORD && parsed.map.FEDERATION_DB_PASSWORD !== secrets.FEDERATION_DB_PASSWORD) {
    throw new Error('FEDERATION_DB_PASSWORD 写入 .env 后与输入不一致');
  }
  requireSafeDotenvToken(parsed.map.FEDERATION_DB_PASSWORD, 'FEDERATION_DB_PASSWORD');
  if (parsed.map.PERSONA_DB_PASSWORD === parsed.map.FEDERATION_DB_PASSWORD) {
    throw new Error('PERSONA_DB_PASSWORD 与 FEDERATION_DB_PASSWORD 必须不同');
  }
  if (opts.bundled && parsed.map.POSTGRES_PASSWORD) {
    if (parsed.map.PERSONA_DB_PASSWORD === parsed.map.POSTGRES_PASSWORD ||
        parsed.map.FEDERATION_DB_PASSWORD === parsed.map.POSTGRES_PASSWORD) {
      throw new Error('worker 数据库密码不能复用 POSTGRES_PASSWORD');
    }
  }
  if (parsed.map.TAPP_STORE_STATS_ENABLED !== 'true' && parsed.map.TAPP_STORE_STATS_ENABLED !== 'false') {
    throw new Error('TAPP_STORE_STATS_ENABLED 必须是 true 或 false');
  }
  var allowCount = (String(envText).match(/^PROXY_ALLOW_DIRECT_UPDATER=/gm) || []).length;
  if (allowCount !== 1) {
    throw new Error('PROXY_ALLOW_DIRECT_UPDATER 出现 ' + allowCount + ' 次，拒绝生成');
  }
  var expected = EXPECTED_ENV_KEYS_BASE.slice();
  if (opts.bundled) {
    expected = expected.concat(['POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD']);
  } else {
    expected = expected.concat(['PERSONA_DATABASE_URL', 'FEDERATION_DATABASE_URL']);
  }
  for (var j = 0; j < expected.length; j++) {
    if (!Object.prototype.hasOwnProperty.call(parsed.map, expected[j])) {
      throw new Error('.env 缺少期望键: ' + expected[j]);
    }
  }
  if (opts.bundled) {
    requireSafeDotenvToken(parsed.map.POSTGRES_PASSWORD, 'POSTGRES_PASSWORD');
    if (parsed.map.POSTGRES_PASSWORD !== secrets.POSTGRES_PASSWORD) {
      throw new Error('POSTGRES_PASSWORD 写入不一致');
    }
  }
  return parsed;
}

function assertGeneratedComposeContract(composeText) {
  var text = String(composeText || '');
  if (!/^\s+federation-worker:/m.test(text) || !/^\s+persona-worker:/m.test(text)) {
    throw new Error('compose 缺少 federation-worker / persona-worker');
  }
  if (!/MYRIAD_PROCESS_ROLE: web/.test(text)) {
    throw new Error('backend 必须设置 MYRIAD_PROCESS_ROLE=web');
  }
  if (!/PROXY_FEDERATION_UPSTREAM: http:\/\/federation-worker:1103/.test(text) ||
      !/PROXY_PERSONA_UPSTREAM: http:\/\/persona-worker:1103/.test(text)) {
    throw new Error('proxy 必须指向 federation-worker / persona-worker');
  }
  if (!/PERSONA_WEB_UPSTREAM: http:\/\/backend:1103/.test(text)) {
    throw new Error('persona-worker 必须设置 PERSONA_WEB_UPSTREAM');
  }
  if (/brew\/articles/.test(text)) {
    throw new Error('对象解引用路径必须是 /phantasi/articles/，不是 /brew/articles/');
  }
  ['MYRIAD_TCB_GUARD_IMAGE', 'MYRIAD_TCB_UPDATER_IMAGE', 'MYRIAD_TCB_GATEWAY_IMAGE'].forEach(function (key) {
    if (text.indexOf('${' + key + ':-') === -1) {
      throw new Error('compose 缺少 ' + key + ' 选择器；TCB 自更新需要它来选精确 digest');
    }
  });
  var external = /networks: \[myriad-net, myriad-admin-net, myriad-backend-ext\]/.test(text);
  if (external && !/MYRIAD_BACKEND_EXTRA_NETWORK: \$\{MYRIAD_BACKEND_EXTRA_NETWORK:-myriad-backend-ext\}/.test(text)) {
    throw new Error('docker-guard 必须透传 MYRIAD_BACKEND_EXTRA_NETWORK，否则 Guard 会拒绝外部库网络');
  }
  ['federation-worker', 'persona-worker'].forEach(function (name) {
    var start = text.indexOf('  ' + name + ':\n');
    // Locate the next service, not nested four-space fields.
    var block = text.slice(start).split(/\n  [a-z][a-z0-9-]*:\n/)[0];
    var networks = block.match(/networks: \[([^\]]+)\]/);
    var expected = external ? 'myriad-net, myriad-backend-ext' : 'myriad-net';
    if (!networks || networks[1] !== expected) throw new Error(name + ': database network does not match backend');
  });
}

function parseMemoryToBytes(value) {
  var m = String(value || '').trim().match(/^(\d+(?:\.\d+)?)([KMGTP])i?B?$/i);
  if (!m) return null;
  var n = parseFloat(m[1]);
  if (!(n > 0) || !isFinite(n)) return null;
  var unit = m[2].toUpperCase();
  var mult = { K: 1024, M: 1024 * 1024, G: 1024 * 1024 * 1024, T: 1024 * 1024 * 1024 * 1024, P: Math.pow(1024, 5) };
  return Math.floor(n * mult[unit]);
}

function isValidMemoryLimit(value) {
  var bytes = parseMemoryToBytes(value);
  if (bytes == null) return false;
  return bytes >= MEM_MIN_BYTES && bytes <= MEM_MAX_BYTES;
}

function isValidPgMajor(version) {
  if (!/^\d+$/.test(String(version))) return false;
  var n = Number(version);
  return n >= PG_VERSION_MIN && n <= PG_VERSION_MAX;
}

/**
 * 镜像引用：versioned tag，可选 @sha256:<64hex>
 * @returns {{ tag: string, digest: string|null, raw: string }|null}
 */
function parseImageRef(raw) {
  var s = String(raw || '').trim();
  if (!s || /^latest$/i.test(s)) return null;
  var digest = null;
  var tagPart = s;
  var digMatch = s.match(/^(.*)@sha256:([a-fA-F0-9]{64})$/i);
  if (digMatch) {
    tagPart = digMatch[1];
    digest = digMatch[2].toLowerCase();
  }
  if (!parseVersionTag(tagPart)) return null;
  return { tag: tagPart, digest: digest, raw: s };
}

function buildImageRef(repoDefault, tag, digest) {
  var base = repoDefault.replace(/\/$/, '');
  if (digest) return base + '@sha256:' + digest;
  return base + ':' + tag;
}

function summarizeNginxDiff(before, after, domain) {
  var items = [];
  if (!before) {
    items.push({ key: 'nginx.summary.defaultTemplate' });
  } else {
    items.push({ key: 'nginx.summary.rewroteDomain', params: { domain: domain } });
    if (before !== after) {
      if (/location\s+\/\s*\{/.test(after) && /proxy_pass\s+http:\/\/127\.0\.0\.1:/.test(after)) {
        items.push({ key: 'nginx.summary.rewroteLocation' });
      }
      if (/acme-challenge/.test(after) && !/acme-challenge/.test(before)) {
        items.push({ key: 'nginx.summary.injectedAcme' });
      }
      items.push({ key: 'nginx.summary.bytes', params: { before: before.length, after: after.length } });
    } else {
      items.push({ key: 'nginx.summary.unchanged' });
    }
  }
  items.push({ key: 'nginx.summary.nginxTRequired' });
  return items;
}

function formatNginxSummary(items) {
  return (items || []).map(function (item) {
    return t(item.key, item.params);
  });
}

// 替换 Nginx 配置中的域名（含宝塔路径与常见 Let's Encrypt 路径）
function replaceNginxDomain(config, newDomain) {
  var oldDomain = extractDomain(config);

  config = config.replace(/server_name\s+([^;]+);/g, function(directive, namesText) {
    var names = namesText.trim().split(/\s+/);
    if (!oldDomain || names.indexOf(oldDomain) === -1) return directive;
    return 'server_name ' + newDomain + ';';
  });

  // 1Panel / 宝塔 / 通用 常见站点目录
  if (oldDomain) {
    var pairs = [
      ['/www/sites/' + oldDomain + '/', '/www/sites/' + newDomain + '/'],
      ['/www/wwwroot/' + oldDomain, '/www/wwwroot/' + newDomain],
      ['/www/wwwlogs/' + oldDomain, '/www/wwwlogs/' + newDomain],
      ['/var/www/' + oldDomain + '/', '/var/www/' + newDomain + '/'],
      ['/var/log/nginx/' + oldDomain, '/var/log/nginx/' + newDomain]
    ];
    pairs.forEach(function (pair) {
      config = config.split(pair[0]).join(pair[1]);
    });
  }

  // Let's Encrypt live / archive 路径
  if (oldDomain && oldDomain !== newDomain) {
    var leLive = new RegExp('/etc/letsencrypt/live/' + escapeRegExp(oldDomain) + '/', 'g');
    var leArchive = new RegExp('/etc/letsencrypt/archive/' + escapeRegExp(oldDomain) + '/', 'g');
    config = config.replace(leLive, '/etc/letsencrypt/live/' + newDomain + '/');
    config = config.replace(leArchive, '/etc/letsencrypt/archive/' + newDomain + '/');
  } else {
    config = config.replace(/\/etc\/letsencrypt\/live\/[^/]+\//g, '/etc/letsencrypt/live/' + newDomain + '/');
    config = config.replace(/\/etc\/letsencrypt\/archive\/[^/]+\//g, '/etc/letsencrypt/archive/' + newDomain + '/');
  }

  return config;
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ========================================
// Docker Hub 最新 versioned tag 解析
// ========================================

var DOCKER_REPOS = {
  backend: 'myriad-backend',
  frontend: 'myriad-frontend',
  proxy: 'myriad-proxy',
  updater: 'myriad-updater'
};

var tagFetchState = {
  loading: false,
  /** @type {Promise<object|null>|null} */
  inflight: null,
  lastError: '',
  lastResolved: null,
  channelTouched: false
};

function parseVersionTag(tag) {
  if (!tag || typeof tag !== 'string') return null;
  // 接受 v1.2.3 / 1.2.3 / v1.2.3-rc.1 / v1.2.3-beta.1 / v1.2.3-nightly.20260101
  var m = tag.match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/i);
  if (!m) return null;
  return {
    raw: tag,
    major: parseInt(m[1], 10),
    minor: parseInt(m[2], 10),
    patch: parseInt(m[3], 10),
    pre: m[4] || null
  };
}

function comparePreRelease(a, b) {
  if (!a && !b) return 0;
  if (!a) return 1;  // 无 pre 的正式版更新
  if (!b) return -1;
  var pa = a.split('.');
  var pb = b.split('.');
  var n = Math.max(pa.length, pb.length);
  for (var i = 0; i < n; i++) {
    var xa = pa[i];
    var xb = pb[i];
    if (xa === undefined) return -1;
    if (xb === undefined) return 1;
    var na = /^\d+$/.test(xa) ? parseInt(xa, 10) : null;
    var nb = /^\d+$/.test(xb) ? parseInt(xb, 10) : null;
    if (na !== null && nb !== null) {
      if (na !== nb) return na - nb;
    } else {
      if (xa < xb) return -1;
      if (xa > xb) return 1;
    }
  }
  return 0;
}

function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  return comparePreRelease(a.pre, b.pre);
}

function pickLatestVersionedTag(tagNames) {
  var parsed = [];
  for (var i = 0; i < tagNames.length; i++) {
    var p = parseVersionTag(tagNames[i]);
    // Automatic defaults use stable versions only; manual preview inputs remain supported.
    if (p && !p.pre) parsed.push(p);
  }
  if (!parsed.length) return null;
  parsed.sort(function(a, b) { return compareSemver(b, a); });
  return parsed[0].raw;
}

function pickLatestCommonVersionedTag(tagLists) {
  if (!tagLists || !tagLists.length) return null;
  var sets = tagLists.map(function(list) {
    var s = {};
    for (var i = 0; i < list.length; i++) s[list[i]] = true;
    return s;
  });
  var candidates = [];
  var first = tagLists[0] || [];
  for (var i = 0; i < first.length; i++) {
    var tag = first[i];
    if (!parseVersionTag(tag)) continue;
    var ok = true;
    for (var j = 1; j < sets.length; j++) {
      if (!sets[j][tag]) { ok = false; break; }
    }
    if (ok) candidates.push(tag);
  }
  return pickLatestVersionedTag(candidates);
}

function suggestChannelFromTag(tag) {
  var parsed = parseVersionTag(String(tag || ''));
  return parsed && parsed.pre ? 'preview' : 'stable';
}

function extractTagNamesFromHubPayload(data) {
  if (!data) return [];
  // Tapp.api 返回 data 字段；有时可能再包一层
  var payload = data;
  if (payload.data && (payload.data.results || Array.isArray(payload.data))) {
    payload = payload.data;
  }
  var results = payload.results;
  if (!Array.isArray(results)) return [];
  var names = [];
  for (var i = 0; i < results.length; i++) {
    if (results[i] && results[i].name) names.push(results[i].name);
  }
  return names;
}


function extractDigestFromHubTag(data) {
  var payload = data;
  if (payload && payload.data && (payload.data.digest || payload.data.images)) {
    payload = payload.data;
  }
  function fromDigestField(value) {
    var m = String(value || '').match(/sha256:([a-fA-F0-9]{64})/i);
    return m ? m[1].toLowerCase() : null;
  }
  var top = fromDigestField(payload && payload.digest);
  if (top) return top;
  var images = payload && payload.images;
  if (!Array.isArray(images)) return null;
  var i;
  for (i = 0; i < images.length; i++) {
    if (images[i] && images[i].architecture === 'amd64') {
      var amd = fromDigestField(images[i].digest);
      if (amd) return amd;
    }
  }
  for (i = 0; i < images.length; i++) {
    var any = fromDigestField(images[i] && images[i].digest);
    if (any) return any;
  }
  return null;
}

async function resolveUpdaterDigest(tag) {
  var repo = DOCKER_REPOS.updater;
  if (typeof Tapp !== 'undefined' && typeof Tapp.api === 'function') {
    var data = await Tapp.api('dockerHubTag', { repo: repo, tag: tag });
    return extractDigestFromHubTag(data);
  }
  if (typeof fetch === 'function') {
    var url = 'https://hub.docker.com/v2/repositories/somekawahitomi/' +
      encodeURIComponent(repo) + '/tags/' + encodeURIComponent(tag);
    var resp = await fetch(url);
    if (!resp.ok) throw new Error(t('tags.hubHttp', { status: resp.status }));
    return extractDigestFromHubTag(await resp.json());
  }
  return null;
}

async function fetchDockerHubTags(repo) {
  // 优先走声明式 Tapp.api（沙箱内禁止裸 fetch）
  if (typeof Tapp !== 'undefined' && typeof Tapp.api === 'function') {
    var data = await Tapp.api('dockerHubTags', { repo: repo });
    return extractTagNamesFromHubPayload(data);
  }
  // 开发/测试环境降级
  if (typeof fetch === 'function') {
    var url = 'https://hub.docker.com/v2/repositories/somekawahitomi/' +
      encodeURIComponent(repo) +
      '/tags?page_size=100&ordering=-last_updated';
    var resp = await fetch(url);
    if (!resp.ok) throw new Error(t('tags.hubHttp', { status: resp.status }));
    var json = await resp.json();
    return extractTagNamesFromHubPayload(json);
  }
  throw new Error(t('tags.hubUnavailable'));
}

function extractGithubReleases(data) {
  var payload = data;
  if (payload && payload.data && (Array.isArray(payload.data) || payload.data.tag_name)) {
    payload = payload.data;
  }
  if (Array.isArray(payload)) return payload;
  return [];
}

function parseReleaseImages(body) {
  var images = {};
  var re = /- (backend|frontend|proxy|updater): `([^`]+)`(?: \(`(sha256:[a-fA-F0-9]{64})`\))?/g;
  var match;
  while ((match = re.exec(String(body || '')))) {
    var ref = match[2];
    var tagMatch = ref.match(/:([^:@]+)$/);
    var tag = tagMatch ? tagMatch[1] : '';
    if (!parseVersionTag(tag)) continue;
    images[match[1]] = {
      tag: tag,
      digest: match[3] ? match[3].slice('sha256:'.length).toLowerCase() : null
    };
  }
  return images;
}

function pickConfirmedGithubRelease(releases) {
  var parsed = [];
  var i;
  for (i = 0; i < releases.length; i++) {
    var rel = releases[i];
    if (!rel || rel.draft || rel.prerelease) continue;
    var tag = parseVersionTag(rel.tag_name);
    if (!tag || tag.pre) continue;
    parsed.push({ release: rel, parsed: tag });
  }
  if (!parsed.length) return null;
  parsed.sort(function (a, b) { return compareSemver(b.parsed, a.parsed); });
  // Components have independent release schedules. A missing image entry is not
  // evidence that the component has an image with the enclosing release's tag.
  var imageTags = { backend: [], frontend: [], proxy: [], updater: [] };
  var updaterDigests = {};
  parsed.forEach(function (entry) {
    var images = parseReleaseImages(entry.release.body);
    Object.keys(imageTags).forEach(function (name) {
      var image = images[name];
      var version = image && parseVersionTag(image.tag);
      if (!version || version.pre) return;
      imageTags[name].push(image.tag);
      if (name === 'updater' && image.digest && !updaterDigests[image.tag]) {
        updaterDigests[image.tag] = image.digest;
      }
    });
  });
  var myriadTag = pickLatestCommonVersionedTag([imageTags.backend, imageTags.frontend]) || '';
  var updaterTag = pickLatestVersionedTag(imageTags.updater) || '';
  return {
    myriadTag: myriadTag,
    proxyTag: pickLatestVersionedTag(imageTags.proxy) || '',
    updaterTag: updaterTag,
    updaterDigest: updaterDigests[updaterTag] || '',
    imageTags: imageTags,
    updaterDigests: updaterDigests,
    versionAligned: !!myriadTag && pickLatestVersionedTag(imageTags.backend) === pickLatestVersionedTag(imageTags.frontend)
  };
}

async function fetchGithubReleases() {
  // 列表接口直接返回 JSON，不跟随 release asset 的 302。
  if (typeof Tapp !== 'undefined' && typeof Tapp.api === 'function') {
    return extractGithubReleases(await Tapp.api('githubReleases', {}));
  }
  if (typeof fetch === 'function') {
    var resp = await fetch('https://api.github.com/repos/Myriad-You/Myriad/releases?per_page=20', {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Myriad-Config-Generator (https://github.com/Myriad-You/tapp-store)'
      }
    });
    if (!resp.ok) throw new Error(t('tags.githubHttp', { status: resp.status }));
    return extractGithubReleases(await resp.json());
  }
  throw new Error(t('tags.githubUnavailable'));
}

function setTagStatus(message, kind) {
  var el = document.getElementById('tag-status');
  if (!el) return;
  el.textContent = message;
  el.classList.remove('is-loading', 'is-ok', 'is-error');
  if (kind) el.classList.add('is-' + kind);
}

function shouldFillTagInput(input, force) {
  if (!input) return false;
  if (force) return true;
  var v = (input.value || '').trim();
  if (!v) return true;
  // 仅覆盖自动填充过的字段，保留用户手改
  return input.dataset.autoFilled === 'true';
}

function applyResolvedTags(resolved, inputs, channelSelect, opts) {
  if (!resolved) return;
  opts = opts || {};
  var force = !!opts.force;

  if (shouldFillTagInput(inputs.myriad, force)) {
    inputs.myriad.value = resolved.myriadTag || '';
    inputs.myriad.dataset.autoFilled = 'true';
  }
  if (shouldFillTagInput(inputs.proxy, force)) {
    inputs.proxy.value = resolved.proxyTag || '';
    inputs.proxy.dataset.autoFilled = 'true';
  }
  if (shouldFillTagInput(inputs.updater, force)) {
    inputs.updater.value = resolved.updaterTag || '';
    inputs.updater.dataset.autoFilled = 'true';
  }

  // state 始终反映输入框当前值
  state.myriadTag = ((inputs.myriad && inputs.myriad.value) || resolved.myriadTag || '').trim();
  state.proxyTag = ((inputs.proxy && inputs.proxy.value) || resolved.proxyTag || '').trim();
  state.updaterTag = ((inputs.updater && inputs.updater.value) || resolved.updaterTag || '').trim();

  if (channelSelect && !tagFetchState.channelTouched) {
    var suggested = suggestChannelFromTag(resolved.myriadTag || resolved.proxyTag || resolved.updaterTag);
    channelSelect.value = suggested;
    state.channel = suggested;
  }
}

function hubListsContain(list, tag) {
  if (!tag || !list) return false;
  for (var i = 0; i < list.length; i++) {
    if (list[i] === tag) return true;
  }
  return false;
}

async function resolveLatestImageTags() {
  // GitHub Release 确认正式版本。服务区经常连不上 Docker Hub，不能让 Hub 失败拖垮确认。
  var settled = await Promise.allSettled([
    fetchDockerHubTags(DOCKER_REPOS.backend),
    fetchDockerHubTags(DOCKER_REPOS.frontend),
    fetchDockerHubTags(DOCKER_REPOS.proxy),
    fetchDockerHubTags(DOCKER_REPOS.updater),
    fetchGithubReleases()
  ]);
  var names = ['backend', 'frontend', 'proxy', 'updater', 'github'];
  var failures = [];
  var i;
  for (i = 0; i < settled.length; i++) {
    if (settled[i].status === 'rejected') {
      var reason = settled[i].reason;
      failures.push(names[i] + ': ' + ((reason && reason.message) ? reason.message : String(reason)));
    }
  }
  function listAt(index) {
    var row = settled[index];
    return row.status === 'fulfilled' && Array.isArray(row.value) ? row.value : [];
  }
  var backendTags = listAt(0);
  var frontendTags = listAt(1);
  var proxyTags = listAt(2);
  var updaterTags = listAt(3);
  var confirmed = pickConfirmedGithubRelease(listAt(4));

  // MYRIAD_TAG is shared by backend + frontend. PROXY_TAG and UPDATER_TAG
  // each take that image's own latest versioned tag (stable only).
  // Merge explicit release evidence with Hub so stale release notes cannot
  // override a newer component image. Never infer an image from a release title.
  function candidates(name, hubTags) {
    return hubTags.concat(confirmed ? confirmed.imageTags[name] : []);
  }
  var backendCandidates = candidates('backend', backendTags);
  var frontendCandidates = candidates('frontend', frontendTags);
  var myriadTag = pickLatestCommonVersionedTag([backendCandidates, frontendCandidates]) || '';
  var proxyTag = pickLatestVersionedTag(candidates('proxy', proxyTags)) || '';
  var updaterTag = pickLatestVersionedTag(candidates('updater', updaterTags)) || '';

  if (!myriadTag && !proxyTag && !updaterTag) {
    var detail = failures.length ? '（' + failures.join('; ') + '）' : '';
    throw new Error(t('tags.sourcesEmpty', { detail: detail }));
  }

  var backendLatest = pickLatestVersionedTag(backendCandidates);
  var frontendLatest = pickLatestVersionedTag(frontendCandidates);
  return {
    myriadTag: myriadTag,
    proxyTag: proxyTag,
    updaterTag: updaterTag,
    // A release digest belongs to its exact updater tag, never another version.
    updaterDigest: (confirmed && confirmed.updaterDigests[updaterTag]) || '',
    githubConfirmed: !!(confirmed && myriadTag && proxyTag && updaterTag &&
      hubListsContain(confirmed.imageTags.backend, myriadTag) && hubListsContain(confirmed.imageTags.frontend, myriadTag) &&
      hubListsContain(confirmed.imageTags.proxy, proxyTag) && hubListsContain(confirmed.imageTags.updater, updaterTag)),
    hubConfirmed: hubListsContain(backendTags, myriadTag) && hubListsContain(frontendTags, myriadTag) &&
      hubListsContain(proxyTags, proxyTag) && hubListsContain(updaterTags, updaterTag),
    backendCount: backendTags.length,
    frontendCount: frontendTags.length,
    proxyCount: proxyTags.length,
    updaterCount: updaterTags.length,
    failures: failures,
    versionAligned: !!myriadTag && backendLatest === frontendLatest,
    commonTag: myriadTag
  };
}

async function refreshLatestTags(inputs, channelSelect, opts) {
  opts = opts || {};
  // 复用进行中的请求，避免「启动拉取未完成时点生成」误失败
  if (tagFetchState.inflight) {
    return tagFetchState.inflight;
  }

  tagFetchState.loading = true;
  tagFetchState.lastError = '';

  var btn = document.getElementById('btn-refresh-tags');
  if (btn) btn.disabled = true;
  setTagStatus(t('tags.loadingHub'), 'loading');

  tagFetchState.inflight = (async function() {
    try {
      var resolved = await resolveLatestImageTags();
      tagFetchState.lastResolved = resolved;
      tagFetchState.confirmedDigest = (resolved.updaterDigest && resolved.updaterTag)
        ? { tag: resolved.updaterTag, digest: resolved.updaterDigest }
        : null;
      // 手动点「刷新」时强制覆盖；自动拉取只填空/自动字段
      applyResolvedTags(resolved, inputs, channelSelect, { force: !!opts.force });
      applyResolvedTagStatus(resolved);
      if (opts.notify) {
        var complete = resolved.myriadTag && resolved.proxyTag && resolved.updaterTag;
        showNotification(
          complete ? (resolved.versionAligned ? t('notify.tagsAligned') : t('notify.tagsMixed')) : t('tags.unresolved'),
          complete ? 'success' : 'error'
        );
      }
      return resolved;
    } catch (err) {
      var msg = (err && err.message) ? err.message : String(err);
      tagFetchState.lastError = msg;
      setTagStatus(t('tags.failStatus', { message: msg }), 'error');
      if (opts.notify) {
        showNotification(t('notify.tagsFailed', { message: msg }), 'error');
      }
      return null;
    } finally {
      tagFetchState.loading = false;
      tagFetchState.inflight = null;
      if (btn) btn.disabled = false;
    }
  })();

  return tagFetchState.inflight;
}

// Whole-site reverse proxy to Myriad proxy — never rewrite to /api-only.
// Federation paths that MUST reach proxy: /.well-known/webfinger, /.well-known/nodeinfo,
// /nodeinfo/2.1, /inbox, /users/, /media/assets/, /phantasi/articles/, /api/*
// (WS under /api/federation/*/ws).
function buildNginxProxyLocation(httpPort, indent) {
  var childIndent = indent + '    ';
  return [
    indent + '# Whole-site → Myriad proxy (SPA + /api + federation). Do NOT proxy only /api.',
    indent + '# Must reach proxy: /.well-known/webfinger, /.well-known/nodeinfo, /nodeinfo/2.1,',
    indent + '# /inbox, /users/, /media/assets/, /phantasi/articles/, /api/* (incl. WS).',
    indent + '# Preserve Host for HTTP Signatures.',
    indent + 'location / {',
    childIndent + 'proxy_pass http://127.0.0.1:' + httpPort + ';',
    '',
    childIndent + 'proxy_set_header Host $host;',
    childIndent + 'proxy_set_header X-Real-IP $remote_addr;',
    childIndent + 'proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
    childIndent + 'proxy_set_header X-Forwarded-Proto $scheme;',
    '',
    childIndent + 'proxy_http_version 1.1;',
    childIndent + 'proxy_set_header Upgrade $http_upgrade;',
    childIndent + 'proxy_set_header Connection "upgrade";',
    '',
    childIndent + 'proxy_connect_timeout 300s;',
    childIndent + 'proxy_send_timeout 300s;',
    childIndent + 'proxy_read_timeout 3600s;',
    childIndent + 'proxy_buffering off;',
    childIndent + 'client_max_body_size 130M;',
    indent + '}'
  ].join('\n');
}

function extractNginxRoot(serverConfig, domain, panelId) {
  var match = serverConfig.match(/(?:^|\n)[ \t]*root\s+([^;]+);/);
  if (match) return match[1].trim();
  var profile = getPanelProfile(panelId || (typeof state !== 'undefined' && state.panelId) || '1panel');
  if (domain) return profile.siteRoot(domain);
  return profile.siteRoot('default');
}

function hasAcmeChallengeLocation(serverConfig) {
  return /location\s+\^~\s+\/\.well-known\/acme-challenge\//.test(serverConfig);
}

function buildAcmeChallengeLocation(siteRoot, indent) {
  var childIndent = indent + '    ';
  return [
    indent + '# ACME (1Panel/certbot): local root BEFORE catch-all. Other /.well-known/* via proxy.',
    indent + 'location ^~ /.well-known/acme-challenge/ {',
    childIndent + 'root ' + siteRoot + ';',
    childIndent + 'allow all;',
    indent + '}'
  ].join('\n');
}

// Ensure ACME challenge is local; keep other /.well-known/* on the whole-site proxy.
function ensureAcmeChallengeLocation(serverConfig, domain, serverIndent, panelId) {
  if (hasAcmeChallengeLocation(serverConfig)) return serverConfig;

  var childIndent = serverIndent + '    ';
  var acmeBlock = buildAcmeChallengeLocation(
    extractNginxRoot(serverConfig, domain, panelId),
    childIndent
  );
  var rootLocation = /(^|\n)([ \t]*)location\s+(?:(?:=|\^~)\s+)?\/\s*\{/;
  var match = rootLocation.exec(serverConfig);
  if (match) {
    var insertAt = match.index + match[1].length;
    return serverConfig.slice(0, insertAt) + acmeBlock + '\n\n' + serverConfig.slice(insertAt);
  }

  var closeBrace = serverConfig.lastIndexOf('}');
  if (closeBrace === -1) return serverConfig;
  return serverConfig.slice(0, closeBrace).replace(/[ \t]*$/, '') +
    '\n\n' + acmeBlock + '\n' + serverConfig.slice(closeBrace);
}

function findClosingBrace(config, openBraceIndex) {
  var depth = 0;
  var quote = '';
  var escaped = false;
  var inComment = false;

  for (var i = openBraceIndex; i < config.length; i += 1) {
    var char = config[i];

    if (inComment) {
      if (char === '\n') inComment = false;
      continue;
    }
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === quote) {
        quote = '';
      }
      continue;
    }
    if (char === '#') {
      inComment = true;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function replaceRootLocation(config, httpPort) {
  var rootLocation = /(^|\n)([ \t]*)location\s+(?:(?:=|\^~)\s+)?\/\s*\{/g;
  var match = rootLocation.exec(config);
  if (!match) return null;

  var start = match.index + match[1].length;
  var openBrace = config.indexOf('{', start);
  var closeBrace = findClosingBrace(config, openBrace);
  if (closeBrace === -1) return null;

  var proxyLocation = buildNginxProxyLocation(httpPort, match[2]);
  return config.slice(0, start) + proxyLocation + config.slice(closeBrace + 1);
}

function findServerBlocks(config) {
  var blocks = [];
  var serverPattern = /^([ \t]*)server\s*\{/gm;
  var match;

  while ((match = serverPattern.exec(config)) !== null) {
    var openBrace = config.indexOf('{', match.index);
    var closeBrace = findClosingBrace(config, openBrace);
    if (closeBrace === -1) break;
    blocks.push({
      start: match.index,
      end: closeBrace + 1,
      indent: match[1],
      text: config.slice(match.index, closeBrace + 1)
    });
    serverPattern.lastIndex = closeBrace + 1;
  }

  return blocks;
}

function serverHasDomain(serverConfig, domain) {
  var directives = serverConfig.match(/server_name\s+[^;]+;/g) || [];
  return directives.some(function(directive) {
    var names = directive.replace(/^server_name\s+/, '').replace(/;$/, '').trim().split(/\s+/);
    return names.indexOf(domain) !== -1;
  });
}

function isRedirectOnlyServer(serverConfig) {
  var servesTls = /\blisten\b[^;]*\bssl\b/.test(serverConfig) || /\bssl_certificate\b/.test(serverConfig);
  var redirectIndex = serverConfig.search(/\breturn\s+30(?:1|2|7|8)\b/);
  var firstLocationIndex = serverConfig.search(/\blocation\b/);
  var redirectsWholeServer = redirectIndex !== -1 &&
    (firstLocationIndex === -1 || redirectIndex < firstLocationIndex);
  var hasUpstreamHandler = /\b(?:proxy_pass|fastcgi_pass|uwsgi_pass|grpc_pass)\b/.test(serverConfig);
  return !servesTls && redirectsWholeServer && !hasUpstreamHandler;
}

function transformServerBlock(serverConfig, httpPort, serverIndent, domain, panelId) {
  var childIndent = serverIndent + '    ';
  var proxyLocation = buildNginxProxyLocation(httpPort, childIndent);
  var profile = getPanelProfile(panelId || '1panel');
  var proxyInclude = profile.proxyIncludeRe
    ? new RegExp(profile.proxyIncludeRe.source, profile.proxyIncludeRe.flags)
    : /^[ \t]*include\s+[^;\n]*\/proxy\/\*\.conf\s*;[ \t]*$/gm;
  var replacedRoot = replaceRootLocation(serverConfig, httpPort);
  var next = serverConfig;

  if (replacedRoot !== null) {
    // Myriad 独占根路径（整站反代，非 /api-only）；移除面板外置代理 include，避免重复 location /。
    next = replacedRoot.replace(proxyInclude, '');
  } else if (proxyInclude.test(serverConfig)) {
    proxyInclude.lastIndex = 0;
    // Replace panel proxy include with whole-site location / (keeps federation paths).
    next = serverConfig.replace(proxyInclude, proxyLocation);
  } else {
    var closeBrace = serverConfig.lastIndexOf('}');
    next = serverConfig.slice(0, closeBrace).replace(/[ \t]*$/, '') +
      '\n\n' + proxyLocation + '\n' + serverConfig.slice(closeBrace);
  }

  return ensureAcmeChallengeLocation(next, domain, serverIndent, panelId);
}

// 将上传的站点配置规范化为 Myriad proxy 整站入口（非 /api-only）。
// 支持同一站点常见的 HTTP 跳转块 + HTTPS 服务块，不修改其他域名。
function replaceNginxUpstreamToProxy(config, httpPort, domain, panelId) {
  var blocks = findServerBlocks(config);
  var replacements = blocks.filter(function(block) {
    return serverHasDomain(block.text, domain) && !isRedirectOnlyServer(block.text);
  }).map(function(block) {
    return {
      start: block.start,
      end: block.end,
      text: transformServerBlock(block.text, httpPort, block.indent, domain, panelId)
    };
  });

  // 从后向前替换，保持前面 block 的索引稳定。
  replacements.reverse().forEach(function(replacement) {
    config = config.slice(0, replacement.start) + replacement.text + config.slice(replacement.end);
  });

  if (replacements.length === 0) {
    throw new Error('上传的 Nginx 配置中未找到域名 ' + domain + ' 的可用 server 块');
  }

  return config;
}

function extractDomain(config) {
  var match = config.match(/server_name\s+([^;]+);/);
  if (match) {
    return match[1].trim().split(/\s+/)[0];
  }
  return null;
}

function normalizeDomain(domain) {
  return domain
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .toLowerCase();
}

function isValidDomain(domain) {
  if (!domain || domain.length > 253) return false;
  // 宽松校验：hostname 形态
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain)
    || domain === 'localhost';
}

function buildCorsOrigins(mainDomain, extraDomain) {
  var origins = ['https://' + mainDomain];
  if (extraDomain && extraDomain !== mainDomain) {
    origins.push('https://' + extraDomain);
  }
  // 常见 www 变体：若主域不是 www 且用户没填额外域，不自动加 www（避免 CORS 过宽）
  return origins.join(',');
}

// Host reachable from backend container (IP / hostname / host.docker.internal)
function isValidDbHost(host) {
  if (!host || typeof host !== 'string') return false;
  var h = host.trim();
  if (!h || h.length > 253) return false;
  if (h === 'localhost' || h === 'host.docker.internal') return true;
  // IPv4
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(h)) {
    var parts = h.split('.');
    for (var i = 0; i < parts.length; i++) {
      var n = Number(parts[i]);
      if (n < 0 || n > 255) return false;
    }
    return true;
  }
  // hostname (incl. docker DNS names)
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(h);
}

var SSLMODE_ALLOWED = {
  '': true,
  disable: true,
  allow: true,
  prefer: true,
  require: true,
  'verify-ca': true,
  'verify-full': true
};

// Docker network names: alphanumeric start, then [A-Za-z0-9_.-]
var DOCKER_NETWORK_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;
function isValidDockerNetworkName(name) {
  return typeof name === 'string' && DOCKER_NETWORK_NAME_RE.test(name);
}

// Build postgres:// URL with encoded user/password; optional sslmode query.
function buildDatabaseUrl(opts) {
  var user = opts.user;
  var password = opts.password;
  var host = opts.host;
  var port = opts.port;
  var database = opts.database;
  var sslmode = (opts.sslmode || '').trim();
  var url = 'postgres://' +
    encodeURIComponent(user) + ':' +
    encodeURIComponent(password) +
    '@' + host + ':' + port + '/' +
    encodeURIComponent(database);
  if (sslmode) {
    url += '?sslmode=' + encodeURIComponent(sslmode);
  }
  return url;
}

// ========================================
// 状态
// ========================================

var state = {
  mainDomain: '',
  extraDomain: '',
  dbPassword: '',
  jwtSecret: '',
  updateToken: '',
  updaterGatewaySecret: '',
  setupSecret: '',
  analyticsSalt: '',
  personaDbPassword: '',
  federationDbPassword: '',
  nginxConfig: null,
  nginxFileName: '',
  extraNginxConfig: null,
  extraNginxFileName: '',
  httpBindAddress: '127.0.0.1',
  httpPort: DEFAULT_HTTP_PORT,
  // 1panel | baota | generic — paths + deploy instructions
  panelId: '1panel',
  // bundled = compose postgres; external = user-managed PG
  dbMode: 'bundled',
  dbVersion: '18',
  dbName: 'myriad',
  dbUser: 'myriad',
  dbHost: '',
  dbPort: 5432,
  dbSslmode: '',
  dbCpuLimit: '1.0',
  dbMemLimit: '1G',
  memoryProfile: 'default',
  limitPreset: 'standard',
  mallocArenaMax: '4',
  // 运行时由 Docker Hub 解析填充，不在源码中写死版本
  myriadTag: '',
  proxyTag: '',
  updaterTag: '',
  myriadDigest: null,
  proxyDigest: null,
  updaterDigest: null,
  channel: 'stable',
  cosignVerify: 'strict',
  // PostgreSQL / backend / frontend 可按宿主机条件限制
  backendCpuLimit: '2.0',
  backendMemLimit: '2G',
  frontendCpuLimit: '1.0',
  frontendMemLimit: '512M',
  netMyriad: 'myriad-net',
  netAdmin: 'myriad-admin-net',
  netGuard: 'myriad-docker-guard-net',
  dbExtraNetwork: '',
  composeHostRoot: '/opt/myriad'
};

// ========================================
// UI 交互
// ========================================

/** 页面监听解绑表；重挂载 / unload 时清空，避免重复绑定 */
var pageLifecycle = {
  ready: false,
  unsubs: []
};

/**
 * 向导：欢迎 → 面板 → 域名 → 站点 → 数据库 → 限额 → 完成；高级为限额页可选。
 * 主路径每次只问一件事。
 */
var WIZARD_FLOW = ['welcome', 'upgrade', 'panel', 'domain', 'site', 'database', 'limits', 'advanced', 'done'];
var WIZARD_META = {
  upgrade: { index: 0, nameKey: 'upgrade.title', back: 'welcome', backLabelKey: 'wizard.welcome' },
  welcome: { index: 0, nameKey: 'wizard.welcome', back: '', backLabelKey: '' },
  panel: { index: 1, nameKey: 'wizard.panel', back: 'welcome', backLabelKey: 'wizard.welcome' },
  domain: { index: 2, nameKey: 'wizard.domain', back: 'panel', backLabelKey: 'wizard.panel' },
  site: { index: 3, nameKey: 'wizard.site', back: 'domain', backLabelKey: 'wizard.domain' },
  database: { index: 4, nameKey: 'wizard.database', back: 'site', backLabelKey: 'wizard.site' },
  limits: { index: 5, nameKey: 'wizard.limits', back: 'database', backLabelKey: 'wizard.database' },
  advanced: { index: 0, nameKey: 'wizard.advanced', back: 'limits', backLabelKey: 'wizard.limits' },
  done: { index: 0, nameKey: '', back: 'limits', backLabelKey: 'wizard.limits' }
};
var WIZARD_TOTAL = 5;
var wizardStep = 'welcome';
var wizardDoneFrom = 'limits';

var LIMIT_PRESETS = {
  small: {
    hintKey: 'limits.hintSmall',
    dbCpu: '0.5', dbMem: '512M',
    backendCpu: '1.0', backendMem: '1G',
    frontendCpu: '0.5', frontendMem: '256M',
    memorySaver: true,
    mallocArenaMax: '2'
  },
  standard: {
    hintKey: 'limits.hintStandard',
    dbCpu: '1.0', dbMem: '1G',
    backendCpu: '2.0', backendMem: '2G',
    frontendCpu: '1.0', frontendMem: '512M',
    memorySaver: false,
    mallocArenaMax: '4'
  },
  large: {
    hintKey: 'limits.hintLarge',
    dbCpu: '2.0', dbMem: '2G',
    backendCpu: '2.0', backendMem: '2G',
    frontendCpu: '1.0', frontendMem: '1G',
    memorySaver: false,
    mallocArenaMax: '8'
  }
};

function resolveMallocArenaMax(preset) {
  var spec = LIMIT_PRESETS[preset];
  return (spec && spec.mallocArenaMax) || '4';
}

function wizardPane(step) {
  return document.querySelector('.cg-ob__pane[data-step="' + step + '"]');
}

function setWizardNote(step, message, tone) {
  var host = document.getElementById('cg-note-' + step);
  if (!host) return;
  host.innerHTML = '';
  if (!message) return;
  var note = document.createElement('p');
  note.className = 'cg-ob-note' + (tone === 'error' ? ' is-error' : '');
  note.textContent = message;
  host.appendChild(note);
}

function renderWizardChrome(step, dir) {
  var meta = WIZARD_META[step] || WIZARD_META.welcome;
  if (step === 'done') {
    meta = {
      index: 0,
      nameKey: '',
      back: wizardDoneFrom,
      backLabelKey: wizardDoneFrom === 'advanced' ? 'wizard.advanced' : 'wizard.limits'
    };
  }
  var side = document.getElementById('cg-top-side');
  var stepEl = document.getElementById('cg-top-step');
  var nameEl = document.getElementById('cg-top-name');
  var progressEl = document.getElementById('cg-top-progress');

  var backLabel = meta.backLabelKey ? t(meta.backLabelKey) : '';
  if (side) {
    if (meta.back) {
      side.innerHTML =
        '<div class="cg-ob-back">' +
        '<button type="button" class="cg-ob-back__hit" data-wizard-back aria-label="' +
        t('common.backAria', { label: backLabel }) + '">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>' +
        '</button>' +
        '<span class="cg-ob-back__label">' + backLabel + '</span>' +
        '</div>';
    } else {
      side.innerHTML = '<span class="cg-ob-brand">' + t('app.brand') + '</span>';
    }
  }

  if (stepEl && nameEl && progressEl) {
    if (meta.index) {
      stepEl.hidden = false;
      nameEl.textContent = meta.nameKey ? t(meta.nameKey) : '';
      progressEl.textContent = t('wizard.progress', { done: meta.index, total: WIZARD_TOTAL });
    } else {
      stepEl.hidden = true;
    }
  }

  WIZARD_FLOW.forEach(function (id) {
    var pane = wizardPane(id);
    if (!pane) return;
    var active = id === step;
    pane.hidden = !active;
    if (active) {
      pane.setAttribute('data-dir', dir || 'fade');
    }
  });
}

var topBarScroll = { el: null, fn: null };

function unbindTopBarDense() {
  if (topBarScroll.el && topBarScroll.fn) {
    topBarScroll.el.removeEventListener('scroll', topBarScroll.fn);
  }
  topBarScroll.el = null;
  topBarScroll.fn = null;
}

function wizardScroller(pane) {
  if (!pane) return null;
  if (pane.classList.contains('is-welcome')) {
    return pane.querySelector('.cg-ob-welcome') || pane;
  }
  return pane.querySelector(':scope > .cg-ob-body') || pane;
}

function bindTopBarDense(scroller) {
  var card = document.getElementById('cg-card');
  unbindTopBarDense();
  if (!card) return;
  function sync() {
    var top = scroller ? scroller.scrollTop : 0;
    var t = Math.min(1, Math.max(0, top / 128));
    card.style.setProperty('--sob-top-dense', (t * t * (3 - 2 * t)).toFixed(3));
  }
  sync();
  if (!scroller) return;
  topBarScroll.el = scroller;
  topBarScroll.fn = sync;
  scroller.addEventListener('scroll', sync, { passive: true });
}

function goWizard(next, dir) {
  if (WIZARD_FLOW.indexOf(next) < 0) return;
  wizardStep = next;
  renderWizardChrome(next, dir || 'fade');
  var pane = wizardPane(next);
  var scroller = wizardScroller(pane);
  if (scroller) scroller.scrollTop = 0;
  bindTopBarDense(scroller);
  if (next === 'site') syncSiteStepUi();
}

function selectedPanelIdFromUi() {
  var selected = document.querySelector('input[name="panel-mode"]:checked');
  var v = selected && selected.value;
  if (v && PANEL_ID_SET[v]) return v;
  return '1panel';
}

function syncSiteStepUi() {
  var profile = getPanelProfile(selectedPanelIdFromUi());
  var mainInput = document.getElementById('main-domain');
  var extraInput = document.getElementById('extra-domain');
  var mainDomain = normalizeDomain(mainInput ? mainInput.value : '');
  var extraDomain = normalizeDomain(extraInput ? extraInput.value : '');
  var domainNote = document.getElementById('cg-site-domain-note');
  var stepsEl = document.getElementById('cg-site-steps');
  var pathEl = document.getElementById('cg-site-path');
  var extraItem = document.getElementById('site-extra-upload');
  var group = document.getElementById('site-upload-group');
  var mainLabel = document.getElementById('site-main-upload-label');
  var extraLabel = document.getElementById('site-extra-upload-label');
  var siteTitle = document.getElementById('site-hero-title');
  var siteLead = document.getElementById('site-hero-lead');
  var noFileHint = document.getElementById('site-nofile-hint');
  var shown = mainDomain || t('site.fallbackDomain');
  var hideUpload = profile.siteMode === 'none';

  if (siteTitle) siteTitle.textContent = t(profile.siteTitle || 'site.title');
  if (siteLead) siteLead.textContent = t(profile.siteLead || 'site.lead');
  if (noFileHint) {
    if (profile.siteHint) {
      noFileHint.hidden = false;
      noFileHint.textContent = t(profile.siteHint);
    } else {
      noFileHint.hidden = true;
    }
  }
  if (group) group.hidden = hideUpload;

  if (domainNote) {
    domainNote.textContent = '';
    if (!mainDomain) {
      domainNote.textContent = t('site.noDomain');
    } else {
      domainNote.appendChild(document.createTextNode(t('site.currentDomain') + '  '));
      var strong = document.createElement('strong');
      strong.textContent = extraDomain ? mainDomain + '  ·  ' + extraDomain : mainDomain;
      domainNote.appendChild(strong);
    }
  }
  if (stepsEl) {
    stepsEl.innerHTML = '';
    (profile.siteSteps || []).forEach(function (text, index) {
      var item = document.createElement('li');
      var num = document.createElement('b');
      num.textContent = String(index + 1);
      var span = document.createElement('span');
      span.textContent = t(text, { domain: shown });
      item.appendChild(num);
      item.appendChild(span);
      stepsEl.appendChild(item);
    });
  }
  if (pathEl) {
    var pathText = profile.siteConfPath
      ? t(profile.siteConfPath, { domain: mainDomain || '<domain>' })
      : '';
    pathEl.hidden = !pathText;
    pathEl.textContent = pathText;
  }
  if (mainLabel) mainLabel.textContent = t('site.confNamed', { name: mainDomain || t('domain.main') });
  if (extraLabel) extraLabel.textContent = t('site.confNamed', { name: extraDomain || t('domain.extra') });
  if (extraItem) extraItem.hidden = hideUpload || !extraDomain;
  if (group) group.classList.toggle('is-single', !extraDomain);
}

function validateWizardStep(step) {
  if (step === 'domain') {
    var mainInput = document.getElementById('main-domain');
    var extraInput = document.getElementById('extra-domain');
    var mainDomain = normalizeDomain(mainInput ? mainInput.value : '');
    var extraDomain = normalizeDomain(extraInput ? extraInput.value : '');
    if (!mainDomain) {
      setWizardNote('domain', t('error.domainNote'), 'error');
      if (mainInput) mainInput.focus();
      return false;
    }
    if (!isValidDomain(mainDomain)) {
      setWizardNote('domain', t('error.domainFormat'), 'error');
      if (mainInput) mainInput.focus();
      return false;
    }
    if (extraDomain && !isValidDomain(extraDomain)) {
      setWizardNote('domain', t('error.extraFormat'), 'error');
      if (extraInput) extraInput.focus();
      return false;
    }
    var portInput = document.getElementById('http-port');
    if (!isValidHttpPort(readHttpPort(portInput))) {
      setWizardNote('domain', t('error.badHttpPort'), 'error');
      if (portInput) portInput.focus();
      return false;
    }
    setWizardNote('domain', '');
    return true;
  }
  if (step === 'database') {
    var mode = document.querySelector('input[name="db-mode"]:checked');
    var isExternal = mode && mode.value === 'external';
    if (!isExternal) {
      setWizardNote('database', '');
      return true;
    }
    var hostInput = document.getElementById('db-host');
    var passInput = document.getElementById('db-password');
    if (!isValidDbHost(hostInput ? hostInput.value.trim() : '')) {
      setWizardNote('database', t('error.dbHostStep'), 'error');
      if (hostInput) hostInput.focus();
      return false;
    }
    if (!passInput || !passInput.value.trim()) {
      setWizardNote('database', t('error.dbPasswordStep'), 'error');
      if (passInput) passInput.focus();
      return false;
    }
    setWizardNote('database', '');
    return true;
  }
  return true;
}

function wizardNextFrom(step) {
  if (step === 'welcome') return 'panel';
  if (step === 'panel') return 'domain';
  if (step === 'domain') return 'site';
  if (step === 'site') return 'database';
  if (step === 'database') return 'limits';
  return '';
}

function disposePage() {
  clearUpgradeSession();
  unbindTopBarDense();
  var list = pageLifecycle.unsubs.slice();
  pageLifecycle.unsubs = [];
  pageLifecycle.ready = false;
  for (var i = 0; i < list.length; i++) {
    try { list[i](); } catch (e) { /* ignore */ }
  }
}

var upgradeSession = { legacy: null, report: null };
var upgradeReadRevision = 0;
var UPGRADE_FIELD_IDS = {
  mainDomain: 'main-domain', extraDomain: 'extra-domain', dbPassword: 'db-password',
  jwtSecret: 'jwt-secret', updateToken: 'update-token', updaterGatewaySecret: 'updater-gateway-secret',
  setupSecret: 'setup-secret', dbName: 'db-name', dbUser: 'db-user', dbHost: 'db-host', dbPort: 'db-port',
  dbSslmode: 'db-sslmode', dbVersion: 'db-version', httpBindAddress: 'http-bind-address', httpPort: 'http-port',
  netMyriad: 'net-myriad', netAdmin: 'net-admin', netGuard: 'net-guard', dbExtraNetwork: 'db-extra-network',
  composeHostRoot: 'compose-host-root', backendCpuLimit: 'backend-cpu-limit', backendMemLimit: 'backend-mem-limit',
  frontendCpuLimit: 'frontend-cpu-limit', frontendMemLimit: 'frontend-mem-limit', dbCpuLimit: 'db-cpu-limit', dbMemLimit: 'db-mem-limit'
};
var UPGRADE_LOCKED_FIELDS = ['db-password', 'jwt-secret', 'update-token', 'updater-gateway-secret', 'setup-secret',
  'db-name', 'db-user', 'db-host', 'db-port', 'db-sslmode', 'db-version', 'db-extra-network',
  'net-myriad', 'net-admin', 'net-guard'];

function generationInputSecret(value) {
  // Legacy values are restored exactly by upgradeGenerated, which safely quotes dotenv.
  return upgradeSession.legacy && value && !isSafeDotenvToken(value) ? generateUpdateToken() : value;
}

function renderUpgradeReport(id, report) {
  var host = document.getElementById(id);
  if (!host) return;
  host.textContent = '';
  if (!report) return;
  ['preserved', 'added', 'warnings'].forEach(function (kind) {
    if (!report[kind] || !report[kind].length) return;
    var heading = document.createElement('h3');
    heading.textContent = t('upgrade.' + kind);
    host.appendChild(heading);
    var list = document.createElement('ul');
    report[kind].forEach(function (item) {
      var row = document.createElement('li');
      row.textContent = String(item);
      list.appendChild(row);
    });
    host.appendChild(list);
  });
}

function invalidateUpgradeInspection() {
  upgradeReadRevision++;
  upgradeSession.active = true;
  ['btn-generate-all', 'btn-generate-advanced'].forEach(function (id) {
    var button = document.getElementById(id); if (button) button.disabled = true;
  });
  Object.keys(UPGRADE_FIELD_IDS).forEach(function (key) {
    var input = document.getElementById(UPGRADE_FIELD_IDS[key]);
    if (!input) return;
    input.value = input.defaultValue || (input.tagName === 'SELECT' ? input.options[0].value : '');
    state[key] = input.type === 'number' ? Number(input.value) : input.value;
  });
  ['analyticsSalt', 'personaDbPassword', 'federationDbPassword', 'guardSelfUpdateToken'].forEach(function (key) { state[key] = ''; });
  document.querySelectorAll('input[name="db-mode"]').forEach(function (radio) {
    radio.checked = radio.defaultChecked;
    if (radio.checked) radio.dispatchEvent(new Event('change', { bubbles: true }));
  });
  ['result-docker-compose', 'result-env', 'result-guard-env', 'result-deploy-notes', 'setup-secret-reminder-value', 'setup-secret-link-value'].forEach(function (id) {
    var output = document.getElementById(id); if (output) output.textContent = '';
  });
  upgradeSession.legacy = null;
  upgradeSession.report = null;
  UPGRADE_LOCKED_FIELDS.concat(['compose-host-root']).forEach(function (id) {
    var el = document.getElementById(id);
    if (el) { el.readOnly = false; el.disabled = false; }
  });
  document.querySelectorAll('input[name="db-mode"]').forEach(function (el) { el.disabled = false; });
  var regen = document.getElementById('gen-db-password');
  if (regen) regen.disabled = false;
  ['upgrade-active', 'btn-continue-upgrade'].forEach(function (id) {
    var el = document.getElementById(id); if (el) el.hidden = true;
  });
  renderUpgradeReport('upgrade-report', null);
  renderUpgradeReport('upgrade-result-report', null);
  var resultSection = document.getElementById('upgrade-result-section');
  if (resultSection) resultSection.hidden = true;
}

function clearUpgradeSession() {
  invalidateUpgradeInspection();
  upgradeSession.active = false;
  ['btn-generate-all', 'btn-generate-advanced'].forEach(function (id) {
    var button = document.getElementById(id); if (button) button.disabled = false;
  });
  upgradeSession.legacy = null;
  upgradeSession.report = null;
  ['upgrade-compose', 'upgrade-env', 'upgrade-compose-file', 'upgrade-env-file'].forEach(function (id) {
    var input = document.getElementById(id);
    if (input) input.value = '';
  });
  UPGRADE_LOCKED_FIELDS.forEach(function (id) {
    var input = document.getElementById(id);
    if (input) { input.readOnly = false; input.disabled = false; }
  });
  document.querySelectorAll('input[name="db-mode"]').forEach(function (el) { el.disabled = false; });
  var regen = document.getElementById('gen-db-password');
  if (regen) regen.disabled = false;
  ['upgrade-status', 'upgrade-report', 'upgrade-result-report'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.textContent = '';
  });
  var banner = document.getElementById('upgrade-active');
  if (banner) banner.hidden = true;
}

function initUpgradeUi() {
  var start = document.getElementById('btn-start-upgrade');
  if (start) pageListen(start, 'click', function () {
    invalidateUpgradeInspection();
    goWizard('upgrade', 'forward');
  });
  var fresh = document.getElementById('btn-start-new');
  if (fresh) pageListen(fresh, 'click', function () {
    clearUpgradeSession();
    refreshCustomSelects();
  });
  ['compose', 'env'].forEach(function (kind) {
    var input = document.getElementById('upgrade-' + kind);
    if (input) pageListen(input, 'input', invalidateUpgradeInspection);
    var file = document.getElementById('upgrade-' + kind + '-file');
    if (file) pageListen(file, 'change', async function () {
      var chosen = file.files && file.files[0];
      if (!chosen) return;
      invalidateUpgradeInspection();
      var revision = upgradeReadRevision;
      var status = document.getElementById('upgrade-status');
      try {
        if (chosen.size > 1024 * 1024) throw new Error(t('upgrade.tooLarge'));
        var text = await chosen.text();
        if (revision !== upgradeReadRevision || file.files[0] !== chosen) return;
        if (text.indexOf('\0') !== -1) throw new Error(t('upgrade.badFile'));
        document.getElementById('upgrade-' + kind).value = text;
        if (status) status.textContent = '';
      } catch (error) { if (status) status.textContent = error.message; }
    });
  });
  var inspect = document.getElementById('btn-inspect-upgrade');
  if (inspect) pageListen(inspect, 'click', function () {
    var status = document.getElementById('upgrade-status');
    try {
      invalidateUpgradeInspection();
      var legacy = UpgradeEngine.inspectLegacy(
        document.getElementById('upgrade-compose').value,
        document.getElementById('upgrade-env').value
      );
      upgradeSession.legacy = legacy;
      upgradeSession.report = legacy.report;
      ['btn-generate-all', 'btn-generate-advanced'].forEach(function (id) {
        var button = document.getElementById(id); if (button) button.disabled = false;
      });
      var originalRoot = document.getElementById('compose-host-root');
      if (originalRoot) originalRoot.readOnly = !!legacy.statePatch.composeHostRoot;
      Object.keys(legacy.statePatch).forEach(function (key) {
        state[key] = legacy.statePatch[key];
        var el = document.getElementById(UPGRADE_FIELD_IDS[key] || '');
        if (el) el.value = String(legacy.statePatch[key]);
      });
      document.querySelectorAll('input[name="db-mode"]').forEach(function (el) {
        el.checked = el.value === legacy.statePatch.dbMode;
        if (el.checked) el.dispatchEvent(new Event('change', { bubbles: true }));
        el.disabled = true;
      });
      UPGRADE_LOCKED_FIELDS.forEach(function (id) {
        var input = document.getElementById(id);
        if (input) { input.readOnly = true; if (input.tagName === 'SELECT') input.disabled = true; }
      });
      var regen = document.getElementById('gen-db-password');
      if (regen) regen.disabled = true;
      var banner = document.getElementById('upgrade-active');
      if (banner) banner.hidden = false;
      renderUpgradeReport('upgrade-report', legacy.report);
      refreshCustomSelects();
      if (status) status.textContent = t('upgrade.inspected');
      var next = document.getElementById('btn-continue-upgrade');
      if (next) next.hidden = false;
    } catch (error) {
      upgradeSession.legacy = null;
      if (status) status.textContent = error.message || t('upgrade.badFile');
      var next = document.getElementById('btn-continue-upgrade');
      if (next) next.hidden = true;
    }
  });
  var next = document.getElementById('btn-continue-upgrade');
  if (next) pageListen(next, 'click', function () { if (upgradeSession.legacy) goWizard('panel', 'forward'); });
}

function initPage() {
  if (pageLifecycle.ready) {
    disposePage();
  }
  pageLifecycle.ready = true;

  var card = document.getElementById('cg-card');
  function onWizardClick(event) {
    var backBtn = event.target.closest('[data-wizard-back]');
    if (backBtn) {
      event.preventDefault();
      var backTo = (WIZARD_META[wizardStep] || {}).back;
      if (backTo) goWizard(backTo, 'back');
      return;
    }
    var nextBtn = event.target.closest('[data-wizard-next]');
    if (!nextBtn) return;
    event.preventDefault();
    if (!validateWizardStep(wizardStep)) return;
    var next = wizardNextFrom(wizardStep);
    if (next) goWizard(next, 'forward');
  }
  if (card) pageListen(card, 'click', onWizardClick);

  var domainForm = wizardPane('domain');
  if (domainForm) {
    pageListen(domainForm, 'submit', function (event) {
      event.preventDefault();
    });
    pageListen(domainForm, 'keydown', function (event) {
      if (event.key !== 'Enter' || event.target.tagName === 'TEXTAREA') return;
      event.preventDefault();
      if (!validateWizardStep('domain')) return;
      goWizard('site', 'forward');
    });
  }

  var databaseForm = wizardPane('database');
  if (databaseForm) {
    pageListen(databaseForm, 'submit', function (event) {
      event.preventDefault();
    });
    pageListen(databaseForm, 'keydown', function (event) {
      if (event.key !== 'Enter' || event.target.tagName === 'TEXTAREA') return;
      event.preventDefault();
      if (!validateWizardStep('database')) return;
      goWizard('limits', 'forward');
    });
  }

  var limitsPane = wizardPane('limits');
  if (limitsPane) {
    pageListen(limitsPane, 'keydown', function (event) {
      if (event.key !== 'Enter' || event.target.tagName === 'TEXTAREA') return;
      event.preventDefault();
      var generateBtn = document.getElementById('btn-generate-all');
      if (generateBtn && !generateBtn.disabled) generateBtn.click();
    });
  }

  var gotoAdvancedBtn = document.getElementById('btn-goto-advanced');
  if (gotoAdvancedBtn) {
    pageListen(gotoAdvancedBtn, 'click', function () {
      goWizard('advanced', 'forward');
    });
  }

  var advancedPane = wizardPane('advanced');
  if (advancedPane) {
    pageListen(advancedPane, 'keydown', function (event) {
      if (event.key !== 'Enter' || event.target.tagName === 'TEXTAREA') return;
      event.preventDefault();
      var generateBtn = document.getElementById('btn-generate-advanced');
      if (generateBtn && !generateBtn.disabled) generateBtn.click();
    });
  }

  initUpgradeUi();
  applyStaticI18n();
  if (typeof Tapp !== 'undefined' && Tapp.ui && typeof Tapp.ui.onLocaleChange === 'function') {
    var offLocale = Tapp.ui.onLocaleChange(function () {
      refreshDynamicI18n();
    });
    if (typeof offLocale === 'function') pageLifecycle.unsubs.push(offLocale);
  }

  goWizard('welcome', 'fade');

  var mainDomainInput = document.getElementById('main-domain');
  var extraDomainInput = document.getElementById('extra-domain');
  var dbPasswordInput = document.getElementById('db-password');
  var jwtSecretInput = document.getElementById('jwt-secret');
  var updateTokenInput = document.getElementById('update-token');
  var gatewaySecretInput = document.getElementById('updater-gateway-secret');
  var setupSecretInput = document.getElementById('setup-secret');
  var dbNameInput = document.getElementById('db-name');
  var dbUserInput = document.getElementById('db-user');
  var dbHostInput = document.getElementById('db-host');
  var dbPortInput = document.getElementById('db-port');
  var dbSslmodeSelect = document.getElementById('db-sslmode');
  var dbModeExternalFields = document.getElementById('db-mode-external-fields');
  var dbResourceGroup = document.getElementById('db-resource-group');
  var dbModeRadios = document.querySelectorAll('input[name="db-mode"]');

  var genDbPasswordBtn = document.getElementById('gen-db-password');
  var generateAllBtn = document.getElementById('btn-generate-all');
  var generateAdvancedBtn = document.getElementById('btn-generate-advanced');

  var uploadNginx = document.getElementById('upload-nginx-conf');
  var fileNginx = document.getElementById('file-nginx-conf');
  var uploadExtraNginx = document.getElementById('upload-extra-nginx-conf');
  var fileExtraNginx = document.getElementById('file-extra-nginx-conf');

  var httpBindAddressSelect = document.getElementById('http-bind-address');
  var httpPortInput = document.getElementById('http-port');
  var dbVersionSelect = document.getElementById('db-version');
  var myriadTagInput = document.getElementById('myriad-tag');
  var proxyTagInput = document.getElementById('proxy-tag');
  var updaterTagInput = document.getElementById('updater-tag');
  var channelSelect = document.getElementById('channel');
  var cosignSelect = document.getElementById('cosign-verify');

  var dbCpuLimitInput = document.getElementById('db-cpu-limit');
  var dbMemLimitInput = document.getElementById('db-mem-limit');
  var backendCpuLimitInput = document.getElementById('backend-cpu-limit');
  var backendMemLimitInput = document.getElementById('backend-mem-limit');
  var frontendCpuLimitInput = document.getElementById('frontend-cpu-limit');
  var frontendMemLimitInput = document.getElementById('frontend-mem-limit');
  var netMyriadInput = document.getElementById('net-myriad');
  var netAdminInput = document.getElementById('net-admin');
  var netGuardInput = document.getElementById('net-guard');
  var dbExtraNetworkInput = document.getElementById('db-extra-network');
  var refreshTagsBtn = document.getElementById('btn-refresh-tags');

  var tagInputs = {
    myriad: myriadTagInput,
    proxy: proxyTagInput,
    updater: updaterTagInput
  };

  function getSelectedDbMode() {
    var selected = document.querySelector('input[name="db-mode"]:checked');
    return (selected && selected.value === 'external') ? 'external' : 'bundled';
  }

  function syncPanelModeUi() {
    state.panelId = selectedPanelIdFromUi();
    document.querySelectorAll('.panel-mode-option').forEach(function (label) {
      var input = label.querySelector('input[name="panel-mode"]');
      if (!input) return;
      label.classList.toggle('is-active', input.checked);
    });
    var profile = getPanelProfile(state.panelId);
    var info = document.getElementById('panel-mode-hint');
    if (info) info.textContent = t(profile.wizardHint || profile.resultsIntro);
  }

  function syncDbModeUi() {
    var mode = getSelectedDbMode();
    state.dbMode = mode;
    var isExternal = mode === 'external';
    if (dbModeExternalFields) dbModeExternalFields.hidden = !isExternal;
    if (dbResourceGroup) dbResourceGroup.hidden = isExternal;
    var dbVersionField = document.getElementById('db-version-field');
    if (dbVersionField) dbVersionField.hidden = isExternal;
    var bundledHint = document.getElementById('db-bundled-hint');
    if (bundledHint) bundledHint.hidden = isExternal;
    var passwordField = document.getElementById('db-password-field');
    if (passwordField) passwordField.hidden = !isExternal;
    // Segmented control active styles
    document.querySelectorAll('.db-mode-option').forEach(function(label) {
      var input = label.querySelector('input[name="db-mode"]');
      if (!input) return;
      label.classList.toggle('is-active', input.checked);
    });
  }

  var panelModeRadios = document.querySelectorAll('input[name="panel-mode"]');
  if (panelModeRadios && panelModeRadios.length) {
    panelModeRadios.forEach(function (radio) {
      pageListen(radio, 'change', syncPanelModeUi);
    });
    syncPanelModeUi();
  }

  if (dbModeRadios && dbModeRadios.length) {
    dbModeRadios.forEach(function(radio) {
      pageListen(radio, 'change', syncDbModeUi);
    });
    syncDbModeUi();
  }

  function applyLimitPreset(preset) {
    var spec = LIMIT_PRESETS[preset];
    if (!spec) return;
    function setVal(id, value) {
      var el = document.getElementById(id);
      if (el) el.value = value;
    }
    setVal('db-cpu-limit', spec.dbCpu);
    setVal('db-mem-limit', spec.dbMem);
    setVal('backend-cpu-limit', spec.backendCpu);
    setVal('backend-mem-limit', spec.backendMem);
    setVal('frontend-cpu-limit', spec.frontendCpu);
    setVal('frontend-mem-limit', spec.frontendMem);
    var saver = document.getElementById('memory-saver');
    if (saver) saver.checked = !!spec.memorySaver;
  }

  function syncLimitPresetUi(mode) {
    state.limitPreset = mode;
    var customFields = document.getElementById('limit-custom-fields');
    var hint = document.getElementById('limit-preset-hint');
    var customBtn = document.getElementById('limit-preset-custom');
    var isCustom = mode === 'custom';
    if (customFields) customFields.hidden = !isCustom;
    if (customBtn) customBtn.setAttribute('aria-pressed', isCustom ? 'true' : 'false');
    document.querySelectorAll('.limit-preset-toggle .cg-choice__card').forEach(function (label) {
      var input = label.querySelector('input[name="limit-preset"]');
      if (!input) return;
      if (isCustom) {
        input.checked = false;
        label.classList.remove('is-active');
      } else {
        label.classList.toggle('is-active', input.checked);
      }
    });
    if (!isCustom) {
      if (customBtn) customBtn.dataset.lastPreset = mode;
      applyLimitPreset(mode);
      if (hint && LIMIT_PRESETS[mode]) hint.textContent = t(LIMIT_PRESETS[mode].hintKey);
    } else if (hint) {
      hint.textContent = t('limits.hintCustom');
    }
    syncDbModeUi();
  }

  function getSelectedLimitPreset() {
    if (document.getElementById('limit-preset-custom') &&
        document.getElementById('limit-preset-custom').getAttribute('aria-pressed') === 'true') {
      return 'custom';
    }
    var selected = document.querySelector('input[name="limit-preset"]:checked');
    return (selected && selected.value) || 'standard';
  }

  var limitPresetRadios = document.querySelectorAll('input[name="limit-preset"]');
  if (limitPresetRadios && limitPresetRadios.length) {
    limitPresetRadios.forEach(function (radio) {
      pageListen(radio, 'change', function () {
        syncLimitPresetUi(radio.value);
      });
    });
  }
  var customLimitBtn = document.getElementById('limit-preset-custom');
  if (customLimitBtn) {
    pageListen(customLimitBtn, 'click', function () {
      if (customLimitBtn.getAttribute('aria-pressed') === 'true') {
        var last = customLimitBtn.dataset.lastPreset || 'standard';
        var radio = document.querySelector('input[name="limit-preset"][value="' + last + '"]');
        if (radio) radio.checked = true;
        syncLimitPresetUi(last);
        return;
      }
      syncLimitPresetUi('custom');
    });
  }
  syncLimitPresetUi(getSelectedLimitPreset());

  function markTagManual(input) {
    if (!input) return;
    input.dataset.autoFilled = 'false';
    if (input.id === 'updater-tag') tagFetchState.confirmedDigest = null;
  }

  [myriadTagInput, proxyTagInput, updaterTagInput].forEach(function(input) {
    if (!input) return;
    pageListen(input, 'input', function() {
      markTagManual(input);
    });
  });

  if (channelSelect) {
    pageListen(channelSelect, 'change', function() {
      tagFetchState.channelTouched = true;
    });
  }

  if (genDbPasswordBtn && dbPasswordInput) {
    pageListen(genDbPasswordBtn, 'click', function() {
      dbPasswordInput.value = generatePassword();
      animateButton(genDbPasswordBtn);
    });
  }

  var copySetupSecretResultBtn = document.getElementById('copy-setup-secret-result');
  if (copySetupSecretResultBtn) {
    pageListen(copySetupSecretResultBtn, 'click', function() {
      var node = document.getElementById('setup-secret-reminder-value');
      var value = ((node && node.textContent) || state.setupSecret || '').trim();
      if (!value) {
        showNotification(t('notify.noSecret'), 'error');
        return;
      }
      copyToClipboard(value, copySetupSecretResultBtn);
    });
  }

  var copySetupSecretLinkBtn = document.getElementById('copy-setup-secret-link');
  if (copySetupSecretLinkBtn) {
    pageListen(copySetupSecretLinkBtn, 'click', function() {
      var node = document.getElementById('setup-secret-link-value');
      var value = ((node && node.textContent) || '').trim();
      if (!value) {
        showNotification(t('notify.noLink'), 'error');
        return;
      }
      copyToClipboard(value, copySetupSecretLinkBtn);
    });
  }

  if (refreshTagsBtn) {
    pageListen(refreshTagsBtn, 'click', function() {
      // 用户明确刷新：覆盖自动/当前值为最新
      refreshLatestTags(tagInputs, channelSelect, { notify: true, force: true });
    });
  }

  setupFileUpload(uploadNginx, fileNginx, function(content, fileName) {
    state.nginxConfig = content;
    state.nginxFileName = fileName;
    showUploadSuccess(uploadNginx, fileName);
  }, function() {
    state.nginxConfig = null;
    state.nginxFileName = '';
  });

  if (uploadExtraNginx && fileExtraNginx) {
    setupFileUpload(uploadExtraNginx, fileExtraNginx, function(content, fileName) {
      state.extraNginxConfig = content;
      state.extraNginxFileName = fileName;
      showUploadSuccess(uploadExtraNginx, fileName);
    }, function() {
      state.extraNginxConfig = null;
      state.extraNginxFileName = '';
    });
  }

  async function runGenerateAll() {
    if (!generateAllBtn || generateAllBtn.disabled) return;
    if (upgradeSession.active && !upgradeSession.legacy) return;
    var generationLegacy = upgradeSession.legacy;
    var generationRevision = upgradeReadRevision;
    function generationIsCurrent() {
      return generationLegacy === upgradeSession.legacy && generationRevision === upgradeReadRevision;
    }
    generateAllBtn.disabled = true;
    if (generateAdvancedBtn) generateAdvancedBtn.disabled = true;

    try {
      var mainDomain = normalizeDomain(mainDomainInput.value);
      var extraDomain = normalizeDomain(extraDomainInput.value || '');
      var dbPassword = generationInputSecret(dbPasswordInput.value.trim());
      var jwtSecret = generationInputSecret(jwtSecretInput.value.trim());
      var updateToken = generationInputSecret(updateTokenInput.value.trim());
      var gatewaySecret = generationInputSecret(gatewaySecretInput ? gatewaySecretInput.value.trim() : '');
      var setupSecret = generationInputSecret(setupSecretInput ? setupSecretInput.value.trim() : '');
      var dbName = dbNameInput.value.trim();
      var dbUser = dbUserInput.value.trim();
      var dbMode = getSelectedDbMode();
      var isExternal = dbMode === 'external';
      state.panelId = selectedPanelIdFromUi();

      if (!mainDomain) {
        showNotification(t('error.needMainDomain'), 'error');
        mainDomainInput.focus();
        return;
      }

      if (!isValidDomain(mainDomain)) {
        showNotification(t('error.badMainDomain'), 'error');
        mainDomainInput.focus();
        return;
      }

      if (extraDomain && !isValidDomain(extraDomain)) {
        showNotification(t('error.badExtraDomain'), 'error');
        extraDomainInput.focus();
        return;
      }

      var postgresIdentifierPattern = /^[a-z][a-z0-9_]{0,62}$/;
      if (!postgresIdentifierPattern.test(dbName)) {
        showNotification(t('error.badDbName'), 'error');
        dbNameInput.focus();
        return;
      }
      if (!postgresIdentifierPattern.test(dbUser)) {
        showNotification(t('error.badDbUser'), 'error');
        dbUserInput.focus();
        return;
      }

      var dbHost = '';
      var dbPort = 5432;
      var dbSslmode = '';
      if (isExternal) {
        dbHost = dbHostInput ? dbHostInput.value.trim() : '';
        if (!isValidDbHost(dbHost)) {
          showNotification(t('error.badDbHost'), 'error');
          if (dbHostInput) dbHostInput.focus();
          return;
        }
        dbPort = parseInt(dbPortInput && dbPortInput.value, 10);
        if (!dbPort || dbPort < 1 || dbPort > 65535) {
          showNotification(t('error.badDbPort'), 'error');
          if (dbPortInput) dbPortInput.focus();
          return;
        }
        dbSslmode = dbSslmodeSelect ? (dbSslmodeSelect.value || '').trim() : '';
        if (!SSLMODE_ALLOWED[dbSslmode]) {
          showNotification(t('error.badSslmode'), 'error');
          if (dbSslmodeSelect) dbSslmodeSelect.focus();
          return;
        }
        // 附加外部子网可选：非空时须为合法 Docker 网络名
        var dbExtraNetwork = (dbExtraNetworkInput && dbExtraNetworkInput.value.trim()) || '';
        if (dbExtraNetwork && !isValidDockerNetworkName(dbExtraNetwork)) {
          showNotification(t('error.badExtraNetwork'), 'error');
          if (dbExtraNetworkInput) dbExtraNetworkInput.focus();
          return;
        }
        state.dbExtraNetwork = dbExtraNetwork;
        // External: keep user password as-is (URL-encoded when building DATABASE_URL)
        if (!dbPassword) {
          showNotification(t('error.needDbPassword'), 'error');
          dbPasswordInput.focus();
          return;
        }
      } else {
        // Bundled: 密钥不足时当场补齐；白名单字符，禁止 .env 注入
        if (!dbPassword || dbPassword.length < 32) {
          dbPassword = generatePassword();
          dbPasswordInput.value = dbPassword;
        }
        try {
          requireSafeDotenvToken(dbPassword, '数据库密码');
        } catch (tokenErr) {
          showNotification(tokenErr.message, 'error');
          dbPasswordInput.focus();
          return;
        }
      }

      // 长度不足才自动生成；长度足够时必须通过白名单（禁换行/#/=/空白）
      if (!jwtSecret || jwtSecret.length < 32) {
        jwtSecret = generateJwtSecret();
        jwtSecretInput.value = jwtSecret;
      }
      if (!updateToken || updateToken.length < 32) {
        updateToken = generateUpdateToken();
        updateTokenInput.value = updateToken;
      }
      if (!gatewaySecret || gatewaySecret.length < 32) {
        gatewaySecret = generateUpdaterGatewaySecret();
        if (gatewaySecretInput) gatewaySecretInput.value = gatewaySecret;
      }
      if (!setupSecret || setupSecret.length < 32) {
        setupSecret = generateSetupSecret();
        if (setupSecretInput) setupSecretInput.value = setupSecret;
      }
      try {
        requireSafeDotenvToken(jwtSecret, 'JWT_SECRET');
        requireSafeDotenvToken(updateToken, 'UPDATE_TOKEN');
        requireSafeDotenvToken(gatewaySecret, 'UPDATER_GATEWAY_SECRET');
        requireSafeDotenvToken(setupSecret, 'MYRIAD_SETUP_SECRET');
      } catch (secErr) {
        showNotification(secErr.message, 'error');
        return;
      }

      var rootInput = document.getElementById('compose-host-root');
      state.composeHostRoot = rootInput ? rootInput.value.trim() : state.composeHostRoot;
      state.mainDomain = mainDomain;
      state.extraDomain = extraDomain;
      state.dbPassword = dbPassword;
      state.jwtSecret = jwtSecret;
      state.updateToken = updateToken;
      state.updaterGatewaySecret = gatewaySecret;
      state.setupSecret = setupSecret;
      state.dbName = dbName;
      state.dbUser = dbUser;
      state.dbMode = dbMode;
      state.dbHost = dbHost;
      state.dbPort = dbPort;
      state.dbSslmode = dbSslmode;
      if (!isExternal) state.dbExtraNetwork = '';

      state.httpBindAddress = httpBindAddressSelect.value || '127.0.0.1';
      if (state.httpBindAddress !== '127.0.0.1' && state.httpBindAddress !== '0.0.0.0') {
        showNotification(t('error.badHttpBind'), 'error');
        httpBindAddressSelect.focus();
        return;
      }

      state.httpPort = readHttpPort(httpPortInput);
      if (!isValidHttpPort(state.httpPort)) {
        showNotification(t('error.badHttpPort'), 'error');
        if (httpPortInput) httpPortInput.focus();
        return;
      }

      state.dbVersion = (dbVersionSelect && dbVersionSelect.value) ? dbVersionSelect.value.trim() : '18';
      if (!isExternal) {
        if (!upgradeSession.legacy && !isValidPgMajor(state.dbVersion)) {
          showNotification(
            t('error.badPgVersion', { min: PG_VERSION_MIN, max: PG_VERSION_MAX }),
            'error'
          );
          if (dbVersionSelect) dbVersionSelect.focus();
          return;
        }
      }

      // 若 tag 为空：等待进行中的拉取，或发起新拉取（不强制覆盖手改字段）
      var myriadTag = (myriadTagInput.value || '').trim();
      var proxyTag = (proxyTagInput.value || '').trim();
      var updaterTag = (updaterTagInput.value || '').trim();
      if (!myriadTag || !proxyTag || !updaterTag) {
        var resolved = await refreshLatestTags(tagInputs, channelSelect, { notify: false, force: false });
        if (!generationIsCurrent()) return;
        if (!resolved && (!myriadTag || !proxyTag || !updaterTag)) {
          showNotification(t('error.emptyTags'), 'error');
          myriadTagInput.focus();
          return;
        }
        myriadTag = (myriadTagInput.value || '').trim();
        proxyTag = (proxyTagInput.value || '').trim();
        updaterTag = (updaterTagInput.value || '').trim();
      }

      state.myriadTag = myriadTag;
      state.proxyTag = proxyTag;
      state.updaterTag = updaterTag;
      state.channel = channelSelect.value || 'stable';
      state.cosignVerify = cosignSelect.value || 'strict';

      state.dbCpuLimit = (dbCpuLimitInput && dbCpuLimitInput.value.trim()) || '1.0';
      state.dbMemLimit = (dbMemLimitInput && dbMemLimitInput.value.trim()) || '1G';
      state.backendCpuLimit = backendCpuLimitInput.value.trim() || '2.0';
      state.backendMemLimit = backendMemLimitInput.value.trim() || '2G';
      state.frontendCpuLimit = frontendCpuLimitInput.value.trim() || '1.0';
      state.frontendMemLimit = frontendMemLimitInput.value.trim() || '512M';
      var memorySaverEl = document.getElementById('memory-saver');
      state.memoryProfile = (memorySaverEl && memorySaverEl.checked) ? 'saver' : 'default';
      state.limitPreset = getSelectedLimitPreset();

      var cpuValues = isExternal
        ? [state.backendCpuLimit, state.frontendCpuLimit]
        : [state.dbCpuLimit, state.backendCpuLimit, state.frontendCpuLimit];
      if (cpuValues.some(function(value) { return !/^\d+(?:\.\d+)?$/.test(value) || Number(value) <= 0; })) {
        showNotification(t('error.badCpu'), 'error');
        return;
      }
      var memoryValues = isExternal
        ? [state.backendMemLimit, state.frontendMemLimit]
        : [state.dbMemLimit, state.backendMemLimit, state.frontendMemLimit];
      if (memoryValues.some(function(value) { return !isValidMemoryLimit(value); })) {
        showNotification(t('error.badMemory'), 'error');
        return;
      }

      if (!state.myriadTag || !state.proxyTag || !state.updaterTag) {
        showNotification(t('error.needTags'), 'error');
        return;
      }

      var myriadRef = parseImageRef(state.myriadTag);
      var proxyRef = parseImageRef(state.proxyTag);
      var updaterRef = parseImageRef(state.updaterTag);
      if (!myriadRef || !proxyRef || !updaterRef) {
        showNotification(t('error.badTag'), 'error');
        return;
      }
      // 存纯 tag（compose 默认 :tag）；digest 单独进 state 供 pin
      state.myriadTag = myriadRef.tag;
      state.proxyTag = proxyRef.tag;
      state.updaterTag = updaterRef.tag;
      if (myriadRef.digest || proxyRef.digest) {
        showNotification(t('error.businessDigest'), 'error');
        return;
      }
      state.myriadDigest = myriadRef.digest;
      state.proxyDigest = proxyRef.digest;
      state.updaterDigest = updaterRef.digest;
      if (!state.updaterDigest && tagFetchState.confirmedDigest &&
          tagFetchState.confirmedDigest.tag === state.updaterTag) {
        state.updaterDigest = tagFetchState.confirmedDigest.digest;
      }
      if (!state.updaterDigest) {
        try {
          var resolvedUpdaterDigest = await resolveUpdaterDigest(state.updaterTag);
          if (!generationIsCurrent()) return;
          // Refresh and manual edits can run while the tag-specific request is
          // pending. Never attach its digest to a newer selection in state.
          if (myriadTagInput.value.trim() !== myriadTag || proxyTagInput.value.trim() !== proxyTag ||
              updaterTagInput.value.trim() !== updaterTag || state.myriadTag !== myriadRef.tag ||
              state.proxyTag !== proxyRef.tag || state.updaterTag !== updaterRef.tag) {
            showNotification(t('tags.changedDuringGeneration'), 'error');
            return;
          }
          state.updaterDigest = resolvedUpdaterDigest;
        } catch (digestErr) {
          showNotification((digestErr && digestErr.message) ? digestErr.message : t('error.needUpdaterDigest'), 'error');
          return;
        }
        if (!state.updaterDigest) {
          showNotification(t('error.needUpdaterDigest'), 'error');
          return;
        }
      }
      // 输入框保留用户原文（可含 digest）
      if (myriadTagInput) myriadTagInput.value = myriadRef.raw;
      if (proxyTagInput) proxyTagInput.value = proxyRef.raw;
      if (updaterTagInput) updaterTagInput.value = updaterRef.raw;

      var netMyriad = (netMyriadInput && netMyriadInput.value.trim()) || state.netMyriad || 'myriad-net';
      var netAdmin = (netAdminInput && netAdminInput.value.trim()) || state.netAdmin || 'myriad-admin-net';
      var netGuard = (netGuardInput && netGuardInput.value.trim()) || state.netGuard || 'myriad-docker-guard-net';
      var netEntries = [
        { key: 'MYRIAD_DOCKER_NETWORK', value: netMyriad },
        { key: 'MYRIAD_ADMIN_NETWORK', value: netAdmin },
        { key: 'MYRIAD_DOCKER_GUARD_NETWORK', value: netGuard }
      ];
      var netNameRe = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
      for (var netIdx = 0; netIdx < netEntries.length; netIdx++) {
        var netEntry = netEntries[netIdx];
        if (!netEntry.value) {
          showNotification(t('error.netEmpty', { key: netEntry.key }), 'error');
          return;
        }
        if (!netNameRe.test(netEntry.value)) {
          showNotification(t('error.netInvalid', { key: netEntry.key }), 'error');
          return;
        }
      }
      // 互斥校验：三个内部子网名两两不同；附加外部子网不得与之撞名
      var extraNetName = (state.dbExtraNetwork || '').trim();
      var seen = {};
      for (var exclIdx = 0; exclIdx < netEntries.length; exclIdx++) {
        var entry = netEntries[exclIdx];
        var prevKey = seen[entry.value];
        if (prevKey) {
          showNotification(
            t('error.netDuplicate', { prev: prevKey, key: entry.key, value: entry.value }),
            'error'
          );
          return;
        }
        seen[entry.value] = entry.key;
        if (extraNetName && extraNetName === entry.value) {
          showNotification(
            t('error.netExtraClash', { key: entry.key, value: extraNetName }),
            'error'
          );
          return;
        }
      }
      state.netMyriad = netMyriad;
      state.netAdmin = netAdmin;
      state.netGuard = netGuard;

      if (!generationIsCurrent()) return;
      try {
        generateConfigs();
      } catch (err) {
        showNotification((err && err.message) ? err.message : t('error.generateFailed'), 'error');
      }
    } finally {
      var awaitingInspection = upgradeSession.active && !upgradeSession.legacy;
      generateAllBtn.disabled = awaitingInspection;
      if (generateAdvancedBtn) generateAdvancedBtn.disabled = awaitingInspection;
    }
  }

  pageListen(generateAllBtn, 'click', function () { void runGenerateAll(); });
  if (generateAdvancedBtn) {
    pageListen(generateAdvancedBtn, 'click', function () { void runGenerateAll(); });
  }

  var resultsHost = document.getElementById('results-section') || card;
  if (resultsHost) {
    pageListen(resultsHost, 'click', function (event) {
      var header = event.target.closest('.result-header');
      if (header && !event.target.closest('button')) {
        var resultCard = header.closest('.result-card');
        if (resultCard) resultCard.classList.toggle('is-open');
        return;
      }
      var copyTextBtn = event.target.closest('[data-copy-text]');
      if (copyTextBtn) {
        copyToClipboard(copyTextBtn.getAttribute('data-copy-text') || '', copyTextBtn);
        return;
      }
      var copyBtn = event.target.closest('.btn-copy');
      if (copyBtn) {
        var copyTarget = copyBtn.getAttribute('data-target');
        var copyNode = document.getElementById('result-' + copyTarget);
        if (copyNode) copyToClipboard(copyNode.textContent, copyBtn);
        return;
      }
      var downBtn = event.target.closest('.btn-download');
      if (downBtn) {
        var downTarget = downBtn.getAttribute('data-target');
        var downNode = document.getElementById('result-' + downTarget);
        if (!downNode) return;
        var filename = downBtn.getAttribute('data-filename');
        if (downTarget === 'main-nginx') filename = state.mainDomain + '.conf';
        else if (downTarget === 'extra-nginx') filename = (state.extraDomain || 'extra') + '.conf';
        downloadFile(downNode.textContent, filename);
      }
    });
  }

  // 自定义下拉（系统 option 列表无法按主题着色）
  enhanceAllSelects();

  if (jwtSecretInput) jwtSecretInput.value = generateJwtSecret();
  if (updateTokenInput) updateTokenInput.value = generateUpdateToken();
  if (gatewaySecretInput) gatewaySecretInput.value = generateUpdaterGatewaySecret();

  // 启动时解析 Docker Hub 最新 versioned tag（不写死版本号）
  refreshLatestTags(tagInputs, channelSelect, { notify: false });
}

function pageListen(target, event, handler, options) {
  if (!target || typeof target.addEventListener !== 'function') return;
  target.addEventListener(event, handler, options);
  pageLifecycle.unsubs.push(function () {
    try {
      target.removeEventListener(event, handler, options);
    } catch (e) { /* ignore */ }
  });
}

function setupFileUpload(uploadBox, fileInput, onLoad, onClear) {
  if (!uploadBox || !fileInput) return;

  pageListen(uploadBox, 'click', function(e) {
    if (e.target.classList.contains('btn-remove')) {
      return;
    }
    fileInput.click();
  });

  pageListen(fileInput, 'change', function() {
    if (fileInput.files.length > 0) {
      readNginxUpload(fileInput.files[0], onLoad);
    }
  });

  pageListen(uploadBox, 'dragover', function(e) {
    e.preventDefault();
    uploadBox.classList.add('dragover');
  });

  pageListen(uploadBox, 'dragleave', function() {
    uploadBox.classList.remove('dragover');
  });

  pageListen(uploadBox, 'drop', function(e) {
    e.preventDefault();
    uploadBox.classList.remove('dragover');
    if (e.dataTransfer.files.length > 0) {
      readNginxUpload(e.dataTransfer.files[0], onLoad);
    }
  });

  var removeBtn = uploadBox.querySelector('.btn-remove');
  if (removeBtn) {
    pageListen(removeBtn, 'click', function(e) {
      e.stopPropagation();
      hideUploadSuccess(uploadBox);
      fileInput.value = '';
      if (typeof onClear === 'function') onClear();
    });
  }
}

function isAllowedNginxFile(file) {
  if (!file) return false;
  var name = String(file.name || '');
  if (/\.conf$/i.test(name)) return true;
  var t = String(file.type || '');
  if (!t || t === 'application/octet-stream') return /\.(conf|txt|nginx)$/i.test(name);
  return /^text\//i.test(t) || t === 'application/x-nginx-conf';
}

function readNginxUpload(file, callback) {
  if (!file) return;
  if (file.size > NGINX_UPLOAD_MAX_BYTES) {
    showNotification(
      t('error.uploadTooLarge', {
        max: Math.floor(NGINX_UPLOAD_MAX_BYTES / 1024),
        current: Math.ceil(file.size / 1024)
      }),
      'error'
    );
    return;
  }
  if (!isAllowedNginxFile(file)) {
    showNotification(t('error.uploadType'), 'error');
    return;
  }
  var reader = new FileReader();
  reader.onload = function(e) {
    var text = e.target.result;
    if (typeof text !== 'string') {
      showNotification(t('error.uploadNotText'), 'error');
      return;
    }
    if (text.indexOf('\0') !== -1) {
      showNotification(t('error.uploadNul'), 'error');
      return;
    }
    if (text.length > NGINX_UPLOAD_MAX_BYTES) {
      showNotification(t('error.uploadTooLong'), 'error');
      return;
    }
    callback(text, file.name);
  };
  reader.onerror = function() {
    showNotification(t('error.uploadRead'), 'error');
  };
  reader.readAsText(file);
}

function showUploadSuccess(uploadBox, fileName) {
  var placeholder = uploadBox.querySelector('.upload-placeholder');
  var success = uploadBox.querySelector('.upload-success');
  var fileNameEl = success.querySelector('.file-name');

  placeholder.hidden = true;
  success.hidden = false;
  fileNameEl.textContent = fileName;
}

function hideUploadSuccess(uploadBox) {
  var placeholder = uploadBox.querySelector('.upload-placeholder');
  var success = uploadBox.querySelector('.upload-success');

  placeholder.hidden = false;
  success.hidden = true;
}

function animateButton(btn) {
  if (!btn) return;
  btn.classList.remove('is-spinning');
  void btn.offsetWidth;
  btn.classList.add('is-spinning');
  var svg = btn.querySelector('svg');
  if (!svg) return;
  svg.addEventListener('animationend', function () {
    btn.classList.remove('is-spinning');
  }, { once: true });
}

// ========================================
// 生成配置
// ========================================

function applyPlaceholders(template, map) {
  var out = template;
  Object.keys(map).forEach(function(key) {
    var re = new RegExp('\\{\\{' + key + '\\}\\}', 'g');
    // Function replacer: avoid $ special sequences in passwords / URLs
    var value = map[key] == null ? '' : String(map[key]);
    out = out.replace(re, function() { return value; });
  });
  return out;
}

function generateConfigs() {
  state.mallocArenaMax = resolveMallocArenaMax(state.limitPreset);
  if ((!upgradeSession.legacy || upgradeSession.legacy.storage.kind === 'bind') && !Storage.supportsBind(state.updaterTag)) throw new Error(t('error.storageUpdater'));
  if (upgradeSession.legacy) {
    var blockedFrom = UpgradeEngine.blockedUpgradeFrom(upgradeSession.legacy, state.myriadTag);
    if (blockedFrom) throw new Error(t('error.upgradeFrom', { from: blockedFrom, target: state.myriadTag, min: UpgradeEngine.MIN_FROM }));
  }
  if (!upgradeSession.legacy && state.dbMode !== 'external' && !isValidPgMajor(state.dbVersion)) {
    throw new Error(t('error.badPgVersion', { min: PG_VERSION_MIN, max: PG_VERSION_MAX }));
  }
  if (!/^\/(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(state.composeHostRoot || '')) {
    throw new Error(t('error.badComposeRoot'));
  }
  if (state.myriadDigest || state.proxyDigest) throw new Error(t('error.businessDigest'));
  if (state.dbExtraNetwork && !isValidDockerNetworkName(state.dbExtraNetwork)) throw new Error(t('error.badExtraNetwork'));
  var corsOrigins = buildCorsOrigins(state.mainDomain, state.extraDomain);
  var isExternal = state.dbMode === 'external';
  var panelId = state.panelId || '1panel';
  var panel = getPanelProfile(panelId);


  var databaseUrl;
  if (isExternal) {
    databaseUrl = buildDatabaseUrl({
      user: state.dbUser,
      password: state.dbPassword,
      host: state.dbHost,
      port: state.dbPort,
      database: state.dbName,
      sslmode: state.dbSslmode
    });
  } else {
    databaseUrl = buildDatabaseUrl({
      user: state.dbUser,
      password: state.dbPassword,
      host: 'postgres',
      port: 5432,
      database: state.dbName,
      sslmode: ''
    });
  }

  var cosignInsecureHint = state.cosignVerify === 'off'
    ? 'UPDATER_ALLOW_INSECURE_COSIGN=true'
    : '# UPDATER_ALLOW_INSECURE_COSIGN=true\n# COSIGN_INSECURE_OK=true';

  var postgresService = '';
  var backendDependsOn = '      backend-volume-init: { condition: service_completed_successfully }\n';
  var updaterPgdataLine = '';
  var updaterPgdataVolume = '';
  var postgresEnvBlock = '';
  var deployNetMembers = 'proxy, frontend, backend, federation-worker, persona-worker';
  var deployMkdir = 'mkdir -p state backups guard-policy';
  var deployDataSection =
    '## 数据\n\n' +
    '`MYRIAD_DB_MODE=external`：不使用 `./pgdata`，Myriad updater **不会** 快照外置数据库。\n' +
    '备份与恢复须由运维自行负责（面板备份、托管 PG 快照、`pg_dump` 等）。\n' +
    '容器访问宿主机/外置库时，主机可能需填 IP、`host.docker.internal` 或 docker bridge 网关。\n';

  if (!isExternal) {
    postgresService = applyPlaceholders(POSTGRES_SERVICE_TEMPLATE, {
      DB_VERSION: state.dbVersion,
      DB_CPU_LIMIT: state.dbCpuLimit,
      DB_MEM_LIMIT: state.dbMemLimit
    });
    backendDependsOn =
      '      postgres: { condition: service_healthy }\n' +
      '      backend-volume-init: { condition: service_completed_successfully }\n';
    updaterPgdataLine = '      UPDATER_PGDATA: /host/compose/pgdata\n';
    updaterPgdataVolume = '      - type: bind\n        source: ${MYRIAD_COMPOSE_HOST_ROOT:-.}/pgdata\n        target: /host/compose/pgdata\n';
    postgresEnvBlock =
      'POSTGRES_DB=' + state.dbName + '\n' +
      'POSTGRES_USER=' + state.dbUser + '\n' +
      'POSTGRES_PASSWORD=' + state.dbPassword + '\n';
    deployNetMembers = 'proxy, frontend, backend, federation-worker, persona-worker, postgres';
    // alpine postgres 镜像系统用户 uid 70；面板文件管理创建目录常为 root → 必须 chown
    deployMkdir =
      'mkdir -p pgdata state backups guard-policy\n' +
      'chown -R 70:70 pgdata\n' +
      'chmod 700 pgdata';
    deployDataSection =
      '## 数据\n\n' +
      '`./pgdata` bind mount → `/var/lib/postgresql`（PG18+；`MYRIAD_DB_MODE=bundled`）。\n' +
      '官方 `postgres:*-alpine` 数据目录须为 **uid 70** 可写；宝塔等用 root 建目录时务必 `chown -R 70:70 pgdata`。\n' +
      '换 PG 大版本前先 dump/restore。\n';
  } else {
    updaterPgdataLine = '      MYRIAD_DB_MODE: ${MYRIAD_DB_MODE:-external}\n';
    // Still document credentials used to build DATABASE_URL (optional for operators)
    postgresEnvBlock =
      '# Credentials used to build DATABASE_URL (external DB; no compose postgres service)\n' +
      '# POSTGRES_DB=' + state.dbName + '\n' +
      '# POSTGRES_USER=' + state.dbUser + '\n';
  }

  deployMkdir = 'cd ' + state.composeHostRoot + ' || exit 1\n' +
    Storage.preparation(upgradeSession.legacy ? upgradeSession.legacy.storage : Storage.layout(), state.composeHostRoot, upgradeSession.legacy ? upgradeSession.legacy.project : 'myriad') + '\n' + deployMkdir;

  var extraNetworkName = isExternal ? (state.dbExtraNetwork || '').trim() : '';
  var backendExtraNetworkRef = extraNetworkName ? ', myriad-backend-ext' : '';
  var extraNetworkDecl = extraNetworkName
    ? '  # External database shared network (external DB mode only).\n' +
      '  # Pre-create it on the host and attach the database container; backend and both\n' +
      '  # workers join it and no other service may. The real Docker name is\n' +
      '  # MYRIAD_BACKEND_EXTRA_NETWORK in .env; Guard accepts it for those three services.\n' +
      '  myriad-backend-ext:\n    external: true\n    name: ${MYRIAD_BACKEND_EXTRA_NETWORK}\n'
    : '';
  var backendExtraNetworkLine = extraNetworkName
    ? 'MYRIAD_BACKEND_EXTRA_NETWORK=' + extraNetworkName + '\n'
    : '';
  var extraNetworkHeader = extraNetworkName ? ' | myriad-backend-ext(external DB)' : '';
  var guardExtraNetworkLine = extraNetworkName
    ? '      # External DB: Guard must see the same network name or it rejects the\n' +
      '      # backend/worker attachment. Defaults to myriad-backend-ext when unset.\n' +
      '      MYRIAD_BACKEND_EXTRA_NETWORK: ${MYRIAD_BACKEND_EXTRA_NETWORK:-myriad-backend-ext}\n'
    : '';

  var deployWorkerDbSection;
  if (isExternal) {
    deployWorkerDbSection =
      '## Worker 数据库\n\n' +
      '外置模式写入 `PERSONA_DATABASE_URL` / `FEDERATION_DATABASE_URL`（同一库，独立登录 `myriad_persona` / `myriad_federation`）。\n' +
      '新装默认由 web 预置 worker 角色：backend 的两项 `*_DB_PASSWORD` 均非空。数据库管理登录必须有权执行角色创建/修改、角色参数、GRANT/REVOKE 和默认权限；仅能连接数据库或执行普通迁移不够。\n' +
      '托管库不允许上述操作时，请 DBA 按 Myriad worker 策略预置独立角色；将 backend 的 `PERSONA_DB_PASSWORD` 与 `FEDERATION_DB_PASSWORD` 同时清空，并把两个 `*_DATABASE_URL` 改成实际预置角色连接。角色权限、连接数和资源限制必须通过 worker 启动检查。升级时保留旧部署的角色管理方式。\n' +
      (extraNetworkName ? 'backend 和两个 worker 均接入附加网络 `myriad-backend-ext`（实际 Docker 名称 `' + extraNetworkName + '`）。先创建该网络并将数据库容器接入；旧版 updater/Guard 需先升级。\n' : '三个进程均须能访问数据库地址。使用 host.docker.internal 时均已写入 host-gateway 映射。\n');
  } else {
    deployWorkerDbSection =
      '## Worker 数据库\n\n' +
      '自动写入互不相同的 `PERSONA_DB_PASSWORD` / `FEDERATION_DB_PASSWORD`，且不复用 `POSTGRES_PASSWORD`。\n' +
      'web 启动后预置 `myriad_persona` / `myriad_federation`。worker 进程拿不到管理员库口令。\n';
  }

  ['analyticsSalt', 'personaDbPassword', 'federationDbPassword', 'guardSelfUpdateToken'].forEach(function (key) {
    if (upgradeSession.legacy && state[key] && !isSafeDotenvToken(state[key])) state[key] = generateUpdateToken();
  });
  if (!state.analyticsSalt) {
    state.analyticsSalt = generateHex(32);
  }
  if (!state.personaDbPassword) {
    state.personaDbPassword = generateUpdateToken();
  }
  if (!state.federationDbPassword) {
    state.federationDbPassword = generateUpdateToken();
  }
  if (state.personaDbPassword === state.federationDbPassword) {
    state.federationDbPassword = generateUpdateToken();
  }
  if (!isExternal && state.dbPassword) {
    if (state.personaDbPassword === state.dbPassword) {
      state.personaDbPassword = generateUpdateToken();
    }
    if (state.federationDbPassword === state.dbPassword ||
        state.federationDbPassword === state.personaDbPassword) {
      state.federationDbPassword = generateUpdateToken();
    }
  }
  requireSafeDotenvToken(state.personaDbPassword, 'PERSONA_DB_PASSWORD');
  requireSafeDotenvToken(state.federationDbPassword, 'FEDERATION_DB_PASSWORD');

  var backendWorkerPasswordLines;
  var federationWorkerDatabaseUrl;
  var personaWorkerDatabaseUrl;
  var workerDatabaseUrlBlock = '';
  if (isExternal) {
    backendWorkerPasswordLines =
      '      PERSONA_DB_PASSWORD: ${PERSONA_DB_PASSWORD:-}\n' +
      '      FEDERATION_DB_PASSWORD: ${FEDERATION_DB_PASSWORD:-}\n';
    federationWorkerDatabaseUrl =
      '${FEDERATION_DATABASE_URL:?Set an independently provisioned worker role URL}';
    personaWorkerDatabaseUrl =
      '${PERSONA_DATABASE_URL:?Set an independently provisioned worker role URL}';
    workerDatabaseUrlBlock =
      'PERSONA_DATABASE_URL=' + buildDatabaseUrl({
        user: 'myriad_persona',
        password: state.personaDbPassword,
        host: state.dbHost,
        port: state.dbPort,
        database: state.dbName,
        sslmode: state.dbSslmode
      }) + '\n' +
      'FEDERATION_DATABASE_URL=' + buildDatabaseUrl({
        user: 'myriad_federation',
        password: state.federationDbPassword,
        host: state.dbHost,
        port: state.dbPort,
        database: state.dbName,
        sslmode: state.dbSslmode
      }) + '\n';
  } else {
    backendWorkerPasswordLines =
      '      PERSONA_DB_PASSWORD: ${PERSONA_DB_PASSWORD:?Run deploy.sh to generate worker DB passwords}\n' +
      '      FEDERATION_DB_PASSWORD: ${FEDERATION_DB_PASSWORD:?Run deploy.sh to generate worker DB passwords}\n';
    federationWorkerDatabaseUrl =
      'postgres://myriad_federation:${FEDERATION_DB_PASSWORD:?Run deploy.sh to generate worker DB passwords}@postgres:5432/' +
      state.dbName;
    personaWorkerDatabaseUrl =
      'postgres://myriad_persona:${PERSONA_DB_PASSWORD:?Run deploy.sh to generate worker DB passwords}@postgres:5432/' +
      state.dbName;
  }
  if (!state.updaterDigest) {
    throw new Error(t('error.needUpdaterDigest'));
  }
  var guardImage = 'docker.io/somekawahitomi/myriad-updater@sha256:' + state.updaterDigest;
  if (!state.guardSelfUpdateToken) {
    state.guardSelfUpdateToken = generateUpdateToken();
  }
  var guardToken = state.guardSelfUpdateToken;

  var map = {
    MYRIAD_DB_MODE: isExternal ? 'external' : 'bundled',
    COMPOSE_START_HINT: 'Prepare storage using DEPLOY.md before docker compose --env-file .env up -d',
    POSTGRES_SERVICE: postgresService,
    BACKEND_DEPENDS_ON: backendDependsOn,
    BACKEND_WORKER_PASSWORD_LINES: backendWorkerPasswordLines,
    FEDERATION_WORKER_DATABASE_URL: federationWorkerDatabaseUrl,
    PERSONA_WORKER_DATABASE_URL: personaWorkerDatabaseUrl,
    WORKER_DATABASE_URL_BLOCK: workerDatabaseUrlBlock,
    UPDATER_PGDATA_LINE: updaterPgdataLine,
    UPDATER_PGDATA_VOLUME: updaterPgdataVolume,
    POSTGRES_ENV_BLOCK: postgresEnvBlock,
    DEPLOY_NET_MEMBERS: deployNetMembers,
    DEPLOY_MKDIR: deployMkdir,
    DEPLOY_DATA_SECTION: deployDataSection,
    DEPLOY_WORKER_DB_SECTION: deployWorkerDbSection,
    DB_VERSION: state.dbVersion,
    POSTGRES_DB: state.dbName,
    POSTGRES_USER: state.dbUser,
    DB_CPU_LIMIT: state.dbCpuLimit,
    DB_MEM_LIMIT: state.dbMemLimit,
    BACKEND_CPU_LIMIT: state.backendCpuLimit,
    BACKEND_MEM_LIMIT: state.backendMemLimit,
    FRONTEND_CPU_LIMIT: state.frontendCpuLimit,
    FRONTEND_MEM_LIMIT: state.frontendMemLimit,
    POSTGRES_PASSWORD: state.dbPassword,
    DATABASE_URL: databaseUrl,
    JWT_SECRET: state.jwtSecret,
    UPDATE_TOKEN: state.updateToken,
    UPDATER_GATEWAY_SECRET: state.updaterGatewaySecret,
    MYRIAD_SETUP_SECRET: state.setupSecret,
    ANALYTICS_SALT: state.analyticsSalt,
    PERSONA_DB_PASSWORD: state.personaDbPassword,
    FEDERATION_DB_PASSWORD: state.federationDbPassword,
    MAIN_DOMAIN: state.mainDomain,
    EXTRA_DOMAIN: state.extraDomain || '',
    CORS_ORIGINS: corsOrigins,
    HTTP_BIND_ADDRESS: state.httpBindAddress,
    HTTP_PORT: String(state.httpPort),
    MYRIAD_DOCKER_NETWORK: state.netMyriad || 'myriad-net',
    MYRIAD_ADMIN_NETWORK: state.netAdmin || 'myriad-admin-net',
    MYRIAD_DOCKER_GUARD_NETWORK: state.netGuard || 'myriad-docker-guard-net',
    MYRIAD_COMPOSE_HOST_ROOT: state.composeHostRoot || '/opt/myriad',
    MYRIAD_GUARD_ENV_FILE: 'guard-policy/docker-guard.env',
    DOCKER_GUARD_IMAGE: guardImage,
    UPDATER_IMAGE_REF: guardImage,
    GUARD_SELF_UPDATE_TOKEN: guardToken,
    DB_EXTRA_HOSTS: isExternal && state.dbHost === 'host.docker.internal' ? '    extra_hosts:\n      - \"host.docker.internal:host-gateway\"\n' : '',
    BACKEND_EXTRA_NETWORK_REF: backendExtraNetworkRef,
    EXTRA_NETWORK_DECL: extraNetworkDecl,
    EXTRA_NETWORK_HEADER: extraNetworkHeader,
    GUARD_EXTRA_NETWORK_LINE: guardExtraNetworkLine,
    BACKEND_EXTRA_NETWORK_LINE: backendExtraNetworkLine,
    MYRIAD_TAG: state.myriadTag,
    PROXY_TAG: state.proxyTag,
    UPDATER_TAG: state.updaterTag,
    CHANNEL: state.channel,
    COSIGN_VERIFY: state.cosignVerify,
    MYRIAD_MEMORY_PROFILE: state.memoryProfile === 'saver' ? 'saver' : 'default',
    MALLOC_ARENA_MAX: state.mallocArenaMax || '4',
    COSIGN_INSECURE_HINT: cosignInsecureHint,
    PANEL_LABEL: t(panel.label),
    PANEL_DEPLOY_SECTION: buildPanelDeploySection(
      panelId,
      state.mainDomain,
      state.httpBindAddress,
      state.httpPort,
      isExternal
    ),
    SITE_ROOT: panel.siteRoot(state.mainDomain),
    ACCESS_LOG: panel.accessLog(state.mainDomain),
    ERROR_LOG: panel.errorLog(state.mainDomain),
    ACME_ROOT: panel.acmeRoot(state.mainDomain),
    ACME_COMMENT: panel.acmeComment,
    EXTRA_SITE_ROOT: state.extraDomain ? panel.siteRoot(state.extraDomain) : '',
    EXTRA_ACCESS_LOG: state.extraDomain ? panel.accessLog(state.extraDomain) : '',
    EXTRA_ERROR_LOG: state.extraDomain ? panel.errorLog(state.extraDomain) : '',
    EXTRA_ACME_ROOT: state.extraDomain ? panel.acmeRoot(state.extraDomain) : '',
    EXTRA_CADDY_BLOCK: state.extraDomain
      ? (state.extraDomain + ' {\n\tencode gzip zstd\n\treverse_proxy ' +
        state.httpBindAddress + ':' + state.httpPort + '\n}\n')
      : ''
  };

  var dockerCompose = applyPlaceholders(DOCKER_COMPOSE_TEMPLATE, map);
  assertGeneratedComposeContract(dockerCompose);
  var envFile = applyPlaceholders(ENV_TEMPLATE, map);
  var guardEnv = applyPlaceholders(GUARD_ENV_TEMPLATE, map);
  var deployNotes = applyPlaceholders(DEPLOY_NOTES_TEMPLATE, map);

  // .env 自检：密钥白名单 + 键集合 + 无注入行
  validateGeneratedEnv(envFile, {
    JWT_SECRET: state.jwtSecret,
    UPDATE_TOKEN: state.updateToken,
    UPDATER_GATEWAY_SECRET: state.updaterGatewaySecret,
    MYRIAD_SETUP_SECRET: state.setupSecret,
    ANALYTICS_SALT: state.analyticsSalt,
    GUARD_SELF_UPDATE_TOKEN: guardToken,
    PERSONA_DB_PASSWORD: state.personaDbPassword,
    FEDERATION_DB_PASSWORD: state.federationDbPassword,
    POSTGRES_PASSWORD: isExternal ? undefined : state.dbPassword
  }, { bundled: !isExternal });

  var proxyFiles = panel.proxyFiles || 'nginx';
  var hasExtra = !!state.extraDomain;
  var mainNginx = '';
  var extraNginx = '';
  var caddyFile = '';
  var nginxSummary = [];
  var verifyProxyLine = '';
  var verifyCommand = 'docker compose -f docker-compose.yml --env-file .env config';
  var cardMain = document.getElementById('card-main-nginx');
  var cardExtra = document.getElementById('card-extra-nginx');
  var cardCaddy = document.getElementById('card-caddy');

  if (proxyFiles === 'caddy') {
    caddyFile = applyPlaceholders(CADDYFILE_TEMPLATE, map).replace(/\n+$/, '\n');
    nginxSummary = [t('nginx.summary.caddy')];
    verifyProxyLine = '- Caddy：' + nginxSummary.join('；');
    verifyCommand = 'caddy validate --config Caddyfile';
    if (cardMain) cardMain.hidden = true;
    if (cardExtra) cardExtra.hidden = true;
    if (cardCaddy) cardCaddy.hidden = false;
  } else if (proxyFiles === 'none') {
    nginxSummary = [t('nginx.summary.platformProxy')];
    verifyProxyLine = '- ' + t('validation.proxyPrefix') + nginxSummary.join('；');
    if (cardMain) cardMain.hidden = true;
    if (cardExtra) cardExtra.hidden = true;
    if (cardCaddy) cardCaddy.hidden = true;
  } else {
    var mainNginxBefore = state.nginxConfig || '';
    if (state.nginxConfig) {
      mainNginx = replaceNginxDomain(state.nginxConfig, state.mainDomain);
      mainNginx = replaceNginxUpstreamToProxy(mainNginx, state.httpPort, state.mainDomain, panelId);
    } else {
      mainNginx = applyPlaceholders(DEFAULT_NGINX_TEMPLATE, map);
    }
    var extraNginxBefore = state.extraNginxConfig || '';
    if (hasExtra) {
      if (state.extraNginxConfig) {
        extraNginx = replaceNginxDomain(state.extraNginxConfig, state.extraDomain);
        extraNginx = replaceNginxUpstreamToProxy(extraNginx, state.httpPort, state.extraDomain, panelId);
      } else {
        extraNginx = applyPlaceholders(DEFAULT_EXTRA_NGINX_TEMPLATE, map);
      }
    }
    nginxSummary = formatNginxSummary(summarizeNginxDiff(mainNginxBefore || null, mainNginx, state.mainDomain));
    if (hasExtra) {
      nginxSummary = nginxSummary.concat(
        formatNginxSummary(summarizeNginxDiff(extraNginxBefore || null, extraNginx, state.extraDomain))
      );
    }
    verifyProxyLine = '- Nginx：' + nginxSummary.join('；');
    verifyCommand = 'nginx -t';
    if (cardMain) cardMain.hidden = false;
    if (cardExtra) cardExtra.hidden = !hasExtra;
    if (cardCaddy) cardCaddy.hidden = true;
  }

  var verifyBlock = [
    '',
    '## 生成校验摘要',
    '',
    upgradeSession.legacy ? '- .env：旧凭据按原值保留并安全引用；请按升级报告核对差异。' : '- .env：新装密钥通过白名单与一致性校验。',
    '- Compose：请执行 `docker compose --env-file .env config`',
    verifyProxyLine,
    '- 命令：`' + verifyCommand + '`——手写解析器不能替代'
  ].join('\n');
  deployNotes = deployNotes + verifyBlock;

  if (upgradeSession.legacy) {
    var migrated = UpgradeEngine.upgradeGenerated({
      compose: dockerCompose, env: envFile, guardEnv: guardEnv, deploy: deployNotes
    }, upgradeSession.legacy);
    dockerCompose = migrated.compose;
    envFile = migrated.env;
    guardEnv = migrated.guardEnv;
    deployNotes = migrated.deploy;
    upgradeSession.report = migrated.report;
    // The migration engine preserves these exact values, including legacy encoding.
    ['jwtSecret', 'updateToken', 'updaterGatewaySecret', 'setupSecret', 'analyticsSalt',
      'personaDbPassword', 'federationDbPassword', 'guardSelfUpdateToken', 'dbPassword'].forEach(function (key) {
      if (upgradeSession.legacy.statePatch[key]) state[key] = upgradeSession.legacy.statePatch[key];
    });
    renderUpgradeReport('upgrade-result-report', migrated.report);
  }
  var upgradeResult = document.getElementById('upgrade-result-section');
  if (upgradeResult) upgradeResult.hidden = !upgradeSession.legacy;
  var traefik = PlatformGuides.buildTraefikConfig(panelId, {
    domain: state.mainDomain, extraDomain: state.extraDomain, httpBind: state.httpBindAddress, httpPort: state.httpPort,
    composeHostRoot: state.composeHostRoot, netMyriad: state.netMyriad, external: isExternal
  });
  var traefikCard = document.getElementById('card-traefik');
  if (traefikCard) traefikCard.hidden = !traefik;
  var traefikOutput = document.getElementById('result-traefik');
  if (traefikOutput) traefikOutput.textContent = traefik ? traefik.content : '';
  var traefikName = document.getElementById('name-traefik');
  if (traefikName) traefikName.textContent = traefik ? traefik.filename : '';

  document.getElementById('result-docker-compose').textContent = dockerCompose;
  document.getElementById('result-env').textContent = envFile;
  var guardResult = document.getElementById('result-guard-env');
  if (guardResult) guardResult.textContent = guardEnv;
  document.getElementById('result-main-nginx').textContent = mainNginx;
  document.getElementById('result-deploy-notes').textContent = deployNotes;
  var caddyResult = document.getElementById('result-caddyfile');
  if (caddyResult) caddyResult.textContent = caddyFile;

  var validationEl = document.getElementById('result-validation');
  if (validationEl) {
    validationEl.textContent = [
      t(upgradeSession.legacy ? 'upgrade.envValidated' : 'validation.envOk'),
      t('validation.proxyOk'),
      t('validation.workersOk'),
      state.myriadDigest || state.proxyDigest || state.updaterDigest
        ? t('validation.digestPinned')
        : t('validation.mutableTag'),
      (proxyFiles === 'caddy' ? t('validation.caddyPrefix') : proxyFiles === 'none' ? t('validation.proxyPrefix') : t('validation.nginxPrefix')) +
        nginxSummary.join('\n  '),
      '',
      'docker compose -f docker-compose.yml --env-file .env config',
      verifyCommand
    ].join('\n');
  }

  applyDoneResultChrome();

  var extraResult = document.getElementById('result-extra-nginx');
  if (extraResult) {
    extraResult.textContent = extraNginx;
  }

  document.getElementById('name-main-nginx').textContent = state.mainDomain + '.conf';
  var nameExtra = document.getElementById('name-extra-nginx');
  if (nameExtra && hasExtra) {
    nameExtra.textContent = state.extraDomain + '.conf';
  }

  var reminder = document.getElementById('setup-secret-reminder');
  var reminderValue = document.getElementById('setup-secret-reminder-value');
  if (reminder) reminder.hidden = !!upgradeSession.legacy;
  if (!upgradeSession.legacy && reminder && reminderValue && state.setupSecret) {
    reminderValue.textContent = state.setupSecret;
    reminder.hidden = false;
    var linkValue = document.getElementById('setup-secret-link-value');
    if (linkValue && state.mainDomain) {
      linkValue.textContent =
        'https://' + state.mainDomain + '/#setup_secret=' + encodeURIComponent(state.setupSecret);
    }
  }

  renderDoneGuide(panelId, {
    domain: state.mainDomain,
    extraDomain: state.extraDomain,
    httpPort: state.httpPort,
    httpBind: state.httpBindAddress,
    external: isExternal
  });

  wizardDoneFrom = wizardStep === 'advanced' ? 'advanced' : 'limits';
  goWizard('done', 'forward');

  showNotification(t(upgradeSession.legacy ? 'upgrade.generated' : 'notify.generated'), 'success');
}

// ========================================
// 通用工具
// ========================================

function copyToClipboard(text, btn) {
  var originalHTML = btn.innerHTML;

  function onSuccess() {
    btn.classList.add('copied');
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg><span>' + t('common.copied') + '</span>';

    setTimeout(function() {
      btn.classList.remove('copied');
      btn.innerHTML = originalHTML;
    }, 2000);

    showNotification(t('notify.copied'), 'success');
  }

  function onError(err) {
    console.error('复制失败:', err);
    showNotification(t('notify.copyFailed'), 'error');
  }

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(onSuccess).catch(function() {
      fallbackCopy(text, onSuccess, onError);
    });
  } else {
    fallbackCopy(text, onSuccess, onError);
  }
}

function fallbackCopy(text, onSuccess, onError) {
  var textArea = document.createElement('textarea');
  textArea.value = text;
  textArea.style.position = 'fixed';
  textArea.style.top = '0';
  textArea.style.left = '0';
  textArea.style.width = '2em';
  textArea.style.height = '2em';
  textArea.style.padding = '0';
  textArea.style.border = 'none';
  textArea.style.outline = 'none';
  textArea.style.boxShadow = 'none';
  textArea.style.background = 'transparent';
  textArea.style.opacity = '0';

  document.body.appendChild(textArea);
  textArea.focus();
  textArea.select();

  try {
    var successful = document.execCommand('copy');
    if (successful) {
      onSuccess();
    } else {
      onError(new Error('execCommand 返回 false'));
    }
  } catch (err) {
    onError(err);
  }

  document.body.removeChild(textArea);
}

function downloadFile(content, filename) {
  if (typeof Tapp !== 'undefined' && Tapp.file && Tapp.file.download) {
    Tapp.file.download(content, filename, 'text/plain;charset=utf-8')
      .then(function() {
        showNotification(t('notify.downloadOk', { filename: filename }), 'success');
      })
      .catch(function(err) {
        console.error('Tapp.file.download 失败:', err);
        fallbackDownload(content, filename);
      });
  } else {
    fallbackDownload(content, filename);
  }
}

function fallbackDownload(content, filename) {
  var dataUrl = 'data:text/plain;charset=utf-8,' + encodeURIComponent(content);

  var a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.style.display = 'none';

  document.body.appendChild(a);
  a.click();

  setTimeout(function() {
    if (a.parentNode) {
      a.parentNode.removeChild(a);
    }
  }, 100);

  showNotification(t('notify.downloadStarted', { filename: filename }), 'success');
}

async function showNotification(message, type) {
  try {
    await Tapp.ui.showNotification({
      title: type === 'success' ? t('notify.success') : type === 'error' ? t('notify.error') : t('notify.info'),
      message: message,
      type: type || 'info'
    });
  } catch (e) {
    console.log('[ConfigGenerator]', message);
  }
}

// ========================================
// 自定义下拉：替换系统 <select> 的 option 菜单
// ========================================

var CHEVRON_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';

function closeAllCustomSelects(exceptRoot) {
  document.querySelectorAll('.cg-select.is-open').forEach(function (root) {
    if (exceptRoot && root === exceptRoot) return;
    root.classList.remove('is-open', 'is-up');
    var menu = root.querySelector('.cg-select-menu');
    var trigger = root.querySelector('.cg-select-trigger');
    if (menu) menu.hidden = true;
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
  });
}

function syncCustomSelectLabel(root, select) {
  var label = root.querySelector('.cg-select-label');
  if (!label || !select) return;
  var opt = select.options[select.selectedIndex];
  var text = opt ? String(opt.textContent || '').trim() : '';
  if (!text && select.value === '') {
    label.textContent = t('common.selectPlaceholder');
    label.classList.add('is-placeholder');
  } else {
    label.textContent = text || select.value;
    label.classList.remove('is-placeholder');
  }
  root.querySelectorAll('.cg-select-option').forEach(function (btn) {
    var selected = btn.getAttribute('data-value') === select.value;
    btn.classList.toggle('is-selected', selected);
    btn.setAttribute('aria-selected', selected ? 'true' : 'false');
  });
}

function enhanceNativeSelect(select) {
  if (!select || select.dataset.cgEnhanced === '1') return;
  if (select.closest('.cg-select')) return;

  select.dataset.cgEnhanced = '1';
  select.classList.add('cg-select-native');

  var root = document.createElement('div');
  root.className = 'cg-select';
  root.dataset.selectId = select.id || '';

  var parent = select.parentNode;
  parent.insertBefore(root, select);
  root.appendChild(select);

  var trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'cg-select-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  if (select.id) trigger.id = select.id + '-trigger';
  if (select.getAttribute('aria-labelledby')) {
    trigger.setAttribute('aria-labelledby', select.getAttribute('aria-labelledby'));
  } else if (select.id) {
    var lab = document.querySelector('label[for="' + select.id + '"]');
    var title = !lab && select.closest('.cg-ob-field');
    if (title) title = title.querySelector('.cg-ob-field__label');
    var named = (lab && lab.id) ? lab : title;
    if (named) {
      if (!named.id) named.id = select.id + '-label';
      trigger.setAttribute('aria-labelledby', named.id);
    }
  }

  var labelSpan = document.createElement('span');
  labelSpan.className = 'cg-select-label';
  var chevron = document.createElement('span');
  chevron.className = 'cg-select-chevron';
  chevron.innerHTML = CHEVRON_SVG;
  trigger.appendChild(labelSpan);
  trigger.appendChild(chevron);

  var menu = document.createElement('div');
  menu.className = 'cg-select-menu';
  menu.setAttribute('role', 'listbox');
  menu.hidden = true;
  if (select.id) menu.id = select.id + '-menu';
  trigger.setAttribute('aria-controls', menu.id || '');

  function rebuildOptions() {
    menu.innerHTML = '';
    for (var i = 0; i < select.options.length; i++) {
      (function (opt, index) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cg-select-option';
        btn.setAttribute('role', 'option');
        btn.setAttribute('data-value', opt.value);
        btn.setAttribute('data-index', String(index));
        if (opt.disabled) {
          btn.disabled = true;
          btn.setAttribute('aria-disabled', 'true');
        }
        btn.textContent = opt.textContent;
        pageListen(btn, 'click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          if (opt.disabled) return;
          select.selectedIndex = index;
          select.value = opt.value;
          // 触发原生 change，供已有监听
          try {
            select.dispatchEvent(new Event('change', { bubbles: true }));
          } catch (err) {
            var ev = document.createEvent('Event');
            ev.initEvent('change', true, true);
            select.dispatchEvent(ev);
          }
          syncCustomSelectLabel(root, select);
          closeAllCustomSelects();
          trigger.focus();
        });
        pageListen(btn, 'mouseenter', function () {
          menu.querySelectorAll('.cg-select-option').forEach(function (el) {
            el.classList.remove('is-active');
          });
          btn.classList.add('is-active');
        });
        menu.appendChild(btn);
      })(select.options[i], i);
    }
    syncCustomSelectLabel(root, select);
  }

  function openMenu() {
    closeAllCustomSelects(root);
    rebuildOptions();
    root.classList.add('is-open');
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    var triggerRect = trigger.getBoundingClientRect();
    var spaceBelow = window.innerHeight - triggerRect.bottom;
    var spaceAbove = triggerRect.top;
    var need = Math.min(240, menu.scrollHeight + 12);
    root.classList.toggle('is-up', spaceBelow < need && spaceAbove > spaceBelow);
    var selected = menu.querySelector('.cg-select-option.is-selected');
    if (selected) {
      selected.classList.add('is-active');
      var menuRect = menu.getBoundingClientRect();
      var selRect = selected.getBoundingClientRect();
      if (selRect.top < menuRect.top) {
        menu.scrollTop -= menuRect.top - selRect.top;
      } else if (selRect.bottom > menuRect.bottom) {
        menu.scrollTop += selRect.bottom - menuRect.bottom;
      }
    }
  }

  function toggleMenu(e) {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (select.disabled) return;
    if (root.classList.contains('is-open')) {
      closeAllCustomSelects();
    } else {
      openMenu();
    }
  }

  pageListen(trigger, 'click', toggleMenu);
  pageListen(trigger, 'keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!root.classList.contains('is-open')) openMenu();
    } else if (e.key === 'Escape') {
      closeAllCustomSelects();
    }
  });

  pageListen(select, 'change', function () {
    syncCustomSelectLabel(root, select);
  });

  root.appendChild(trigger);
  root.appendChild(menu);
  root.cgRebuildOptions = rebuildOptions;
  rebuildOptions();
}

function enhanceAllSelects() {
  document.querySelectorAll('select.form-select').forEach(function (sel) {
    enhanceNativeSelect(sel);
  });
  // 点击外部关闭
  pageListen(document, 'click', function (e) {
    if (e.target && e.target.closest && e.target.closest('.cg-select')) return;
    closeAllCustomSelects();
  });
  pageListen(document, 'keydown', function (e) {
    if (e.key === 'Escape') closeAllCustomSelects();
  });
}

// ========================================
// 生命周期入口
// ========================================

(function() {
  var mode = window._TAPP_MODE;
  var hasHtml = window._TAPP_HAS_HTML;

  if (mode === 'page' || hasHtml) {
    if (typeof Tapp !== 'undefined' && Tapp.lifecycle && typeof Tapp.lifecycle.onReady === 'function') {
      Tapp.lifecycle.onReady(function() {
        initPage();
      });
      if (typeof Tapp.lifecycle.onUnload === 'function') {
        Tapp.lifecycle.onUnload(function() {
          disposePage();
        });
      } else if (typeof Tapp.lifecycle.onDestroy === 'function') {
        Tapp.lifecycle.onDestroy(function() {
          disposePage();
        });
      }
    } else {
      // 开发预览 / 无 Tapp 宿主
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initPage, { once: true });
      } else {
        initPage();
      }
      window.addEventListener('pagehide', disposePage, { once: false });
    }
  }
})();
