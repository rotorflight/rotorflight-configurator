import assert from "node:assert/strict";
import child_process from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import stream from "node:stream";

import innoSetup from "@quanle94/innosetup";
import { ZipArchive } from "archiver";
import { sync as commandExistsSync } from "command-exists";
import cordovaPkg from "cordova-lib";
import { glob } from "glob";
import gulp from "gulp";
import deb from "gulp-debian";
import jeditor from "gulp-json-editor";
import rename from "gulp-rename";
import replace from "gulp-replace";
import logger from "gulplog";
import minimist from "minimist";
import nwbuild from "nw-builder";
import buildRpm from "rpm-builder";
import source from "vinyl-source-stream";
import * as vite from "vite";

import pkg from "./package.json" with { type: "json" };
import { getAppIdentity } from "./release-channel.mjs";

// Replace dev mode paths
pkg.main = "index.html";
pkg.window.icon = "images/rf_icon.png";
delete pkg["node-remote"];

// Each release line installs side by side with the others; see
// release-channel.mjs.
const identity = getAppIdentity(pkg);

const { cordova } = cordovaPkg;

const argv = minimist(process.argv.slice(2));

const BUNDLE_DIR = "./bundle";
const APP_DIR = "./app";
const REDIST_DIR = "./redist";

// public/ entries that are symlinks in git
const PUBLIC_LINKS = ["images", "libraries", "locales", "resources"];

const LINUX_INSTALL_DIR = "/opt/rotorflight";
const LINUX_APP_DIR = `${LINUX_INSTALL_DIR}/${identity.name}`;

const NWJS_CACHE_DIR = "nwjs_cache";
const NWJS_VERSION = "0.109.1";
const NWJS_ARCH = {
  x86: "ia32",
  x86_64: "x64",
  arm64: "arm64",
};
const NWJS_VERSION_MANIFEST = "https://nwjs.io/versions.json";

// Inno Setup architecture identifiers per build arch
const INNO_ARCH_ALLOWED = {
  x86: "x86 x64",
  x86_64: "x64",
  arm64: "arm64",
};
const INNO_ARCH_64BIT_MODE = {
  x86: "",
  x86_64: "x64",
  arm64: "arm64",
};

const context = {};
parseArgs();

export const app = build_app();
export const bundle = build_bundle();
export const redist = build_redist();
export const dev_client = run_dev_client();
export const debug = run_debug();

function clean_app() {
  return runAsync(fs.rm(APP_DIR, { recursive: true, force: true }));
}

function clean_bundle() {
  return runAsync(fs.rm(BUNDLE_DIR, { recursive: true, force: true }));
}

function clean_redist() {
  return runAsync(fs.rm(REDIST_DIR, { recursive: true, force: true }));
}

function build_bundle() {
  return gulp.series(
    clean_bundle,
    bundle_vite,
    bundle_public_links,
    bundle_src,
    bundle_deps,
  );
}

function bundle_vite() {
  const backend = context.target.platform === "android" ? "cordova" : "nwjs";
  return runAsync(
    vite.build({ define: { __BACKEND__: JSON.stringify(backend) } }),
  );
}

/**
 * Some public/ entries are git symlinks. A checkout without symlink support
 * (the default on Windows) has a text file holding the link target instead,
 * which Vite copies as is, leaving the app without its translations and
 * images. Put the real directories in place.
 */
function bundle_public_links() {
  return runAsync(async () => {
    for (const name of PUBLIC_LINKS) {
      const target = path.join(BUNDLE_DIR, name);
      if ((await fs.stat(target)).isDirectory()) continue;

      const link = (await fs.readFile(target, "utf8")).trim();
      await fs.rm(target);
      await fs.cp(path.resolve("public", link), target, { recursive: true });
    }
  });
}

function bundle_src() {
  const distSources = [
    "./src/tabs/**/*.html",
    "!./src/tabs/map.html",
    "!./src/tabs/receiver_msp.html",
  ];
  // NW.js names the profile directory (settings, caches) and the
  // single-instance lock after the manifest's name, so give each release
  // line its own.
  const manifest = {
    ...pkg,
    name: identity.name,
    window: { ...pkg.window, title: identity.productName },
  };
  const packageJson = new stream.Readable();
  packageJson.push(JSON.stringify(manifest, undefined, 2));
  packageJson.push(null);

  return packageJson
    .pipe(source("package.json"))
    .pipe(gulp.src(distSources, { base: "." }))
    .pipe(gulp.src(["pnpm-lock.yaml", "pnpm-workspace.yaml"]))
    .pipe(gulp.dest(BUNDLE_DIR));
}

function bundle_deps() {
  return runAsync(
    new Promise((resolve, reject) =>
      child_process.exec(
        "pnpm install --prod --frozen-lockfile --node-linker=hoisted",
        { cwd: BUNDLE_DIR },
        (err) => (err ? reject(err) : resolve()),
      ),
    ),
  );
}

function helper_build_app_cordova() {
  context.appdir = `${APP_DIR}/${context.target.platform}`;

  return gulp.series(
    build_bundle(),
    cordova_copy_www,
    cordova_resources,
    cordova_include_www,
    cordova_copy_src,
    cordova_rename_src_config,
    cordova_rename_src_package,
    cordova_packagejson,
    cordova_configxml,
    cordova_deps,
    cordova_build,
  );
}

function build_app() {
  const app_helper =
    context.target.platform === "android"
      ? helper_build_app_cordova
      : helper_build_app_nwjs;

  return gulp.series(clean_app, app_helper());
}

function helper_build_app_nwjs() {
  const tasks = [build_bundle(), build_app_nwjs];

  switch (context.target.platform) {
    case "linux":
      tasks.push(build_nwjs_unix_permissions);
      tasks.push(build_nwjs_linux_desktop_entry);
      tasks.push(build_nwjs_linux_assets);
      break;

    case "osx":
      tasks.push(build_nwjs_unix_permissions);
      break;
  }

  return gulp.series(tasks);
}

function build_app_nwjs() {
  const { platform, arch, flavor } = context.target;
  context.appdir = `${APP_DIR}/${platform}_${arch}`;

  const platformOpts = {
    osx: {
      icon: "./src/images/rf_icon.icns",
      CFBundleIdentifier: identity.bundleId,
      CFBundleName: identity.productName,
      CFBundleDisplayName: identity.productName,
    },
    win: {
      icon: "./src/images/rf_icon.ico",
      productName: identity.productName,
    },
  };

  return runAsync(
    nwbuild({
      platform,
      arch: NWJS_ARCH[arch],
      outDir: context.appdir,
      flavor: flavor === "debug" ? "sdk" : "normal",
      // The executable keeps its name; the manifest's name is per line now.
      app: { name: pkg.name, ...platformOpts[platform] },
      version: NWJS_VERSION,
      cacheDir: NWJS_CACHE_DIR,
      glob: false,
      srcDir: BUNDLE_DIR,
      manifestUrl: NWJS_VERSION_MANIFEST,
    }),
  );
}

// Our desktop entry, named per line, replaces the one nw-builder writes.
function build_nwjs_linux_desktop_entry() {
  return runAsync(
    fs.rm(`${context.appdir}/${pkg.name}.desktop`, { force: true }),
  );
}

function build_nwjs_linux_assets() {
  return gulp
    .src("assets/linux/**")
    .pipe(replace("{{name}}", identity.productName))
    .pipe(replace("{{installdir}}", LINUX_APP_DIR))
    .pipe(
      rename((file) => {
        if (file.extname === ".desktop") file.basename = identity.name;
      }),
    )
    .pipe(gulp.dest(context.appdir));
}

/**
 * Nw.js archives do not have any permissions set for group and other.
 * Apply the correct permissions.
 */
async function build_nwjs_unix_permissions() {
  return runAsync(async () => {
    const ignore = [
      // bundle - linux
      `${context.appdir}/package.nw/**/*`,
      // bundle - osx
      `${context.appdir}/${pkg.name}.app/Contents/Resources/app.nw/**/*`,
    ];

    const dirs = await glob(`${context.appdir}/**/*/`, { ignore });
    for (const dir of dirs) {
      await fs.chmod(dir, 0o755);
    }

    const files = await glob(`${context.appdir}/**/*`, { nodir: true, ignore });
    for (const file of files) {
      let mode = 0o644;

      const stats = await fs.stat(file);
      if (stats.mode & fs.constants.S_IXUSR) {
        mode |=
          fs.constants.S_IXUSR | fs.constants.S_IXGRP | fs.constants.S_IXOTH;
      }

      await fs.chmod(file, mode);
    }
  });
}

function build_redist() {
  return gulp.series(
    clean_redist,
    build_app(),
    mkdir_redist,
    helper_build_redist(),
  );
}

function mkdir_redist() {
  return runAsync(fs.mkdir(REDIST_DIR, { recursive: true }));
}

function helper_build_redist() {
  switch (context.target.platform) {
    case "linux":
      return build_redist_linux();

    case "osx":
      return build_redist_osx;

    case "win":
      return build_redist_win();

    case "android":
      return build_redist_apk;

    default:
      return nop;
  }
}

function build_redist_linux() {
  return gulp.parallel(build_redist_tar_xz, build_redist_deb, build_redist_rpm);
}

function build_redist_tar_xz() {
  const { platform, arch } = context.target;

  const filename = `${pkg.name}_${pkg.version}_${platform}_${arch}.tar.xz`;
  const output = `${path.relative(context.appdir, REDIST_DIR)}/${filename}`;
  const command = `tar -cJf '${output}' --transform 's|^\\./|rotorflight-configurator-${pkg.version}/|' .`;

  return runAsync(
    new Promise((resolve, reject) =>
      child_process.exec(command, { cwd: context.appdir }, (err) =>
        err ? reject(err) : resolve(),
      ),
    ),
  );
}

function build_redist_deb(done) {
  const { arch } = context.target;

  if (!commandExistsSync("dpkg-deb")) {
    logger.warn(
      `dpkg-deb command not found, not generating deb package for ${arch}`,
    );
    done();
    return;
  }

  const archmap = {
    x86: "i386",
    x86_64: "amd64",
    arm64: "arm64",
  };

  return gulp.src([`${context.appdir}/*`]).pipe(
    deb({
      package: identity.name,
      version: pkg.version,
      section: "base",
      priority: "optional",
      architecture: archmap[arch],
      maintainer: pkg.author,
      description: pkg.description,
      preinst: [`rm -rf ${LINUX_APP_DIR}`],
      postinst: [
        `chown root:root ${LINUX_INSTALL_DIR}`,
        `chown -R root:root ${LINUX_APP_DIR}`,
        `xdg-desktop-menu install ${LINUX_APP_DIR}/${identity.name}.desktop`,
      ],
      prerm: [`xdg-desktop-menu uninstall ${identity.name}.desktop`],
      changelog: [],
      _target: LINUX_APP_DIR,
      _out: REDIST_DIR,
      _copyright: "assets/linux/copyright",
      _clean: true,
    }),
  );
}

function build_redist_rpm() {
  const { arch } = context.target;

  if (!commandExistsSync("rpmbuild")) {
    console.warn(
      `rpmbuild command not found, not generating rpm package for ${arch}`,
    );
    return;
  }

  const regex = /-/g;

  const archmap = {
    x86: "i386",
    x86_64: "x86_64",
    arm64: "aarch64",
  };

  const options = {
    name: identity.name,
    version: pkg.version.replace(regex, "_"), // RPM does not like release candidate versions
    buildArch: archmap[arch],
    vendor: pkg.author,
    summary: pkg.description,
    license: "GNU General Public License v3.0",
    prefix: "/opt",
    files: [
      {
        cwd: context.appdir,
        src: "*",
        dest: LINUX_APP_DIR,
      },
    ],
    postInstallScript: [
      `xdg-desktop-menu install ${LINUX_APP_DIR}/${identity.name}.desktop`,
    ],
    preUninstallScript: [`xdg-desktop-menu uninstall ${identity.name}.desktop`],
    tempDir: `${REDIST_DIR}/tmp-rpm-build-${arch}`,
    keepTemp: false,
    verbose: false,
    rpmDest: REDIST_DIR,
    execOpts: { maxBuffer: 1024 * 1024 * 16 },
  };

  return runAsync(
    new Promise((resolve, reject) =>
      buildRpm(options, (err) => (err ? reject(err) : resolve())),
    ),
  );
}

function build_redist_osx() {
  return runAsync(async () => {
    const appdmg = (await import("appdmg")).default;

    const targetPath = `${REDIST_DIR}/${pkg.name}_${pkg.version}_macos_${context.target.arch}.dmg`;

    await new Promise((resolve, reject) => {
      const builder = appdmg({
        target: targetPath,
        basepath: context.appdir,
        specification: {
          // The volume name; macOS caps it at 27 characters.
          title: pkg.productName,
          contents: [
            { x: 448, y: 342, type: "link", path: "/Applications" },
            {
              x: 192,
              y: 344,
              type: "file",
              path: `${pkg.name}.app`,
              name: `${identity.productName}.app`,
            },
          ],
          background: `${import.meta.dirname}/assets/osx/dmg-background.png`,
          format: "UDZO",
          window: {
            size: {
              width: 638,
              height: 479,
            },
          },
        },
      });

      builder.on("progress", (info) =>
        logger.info(
          info.current +
            "/" +
            info.total +
            " " +
            info.type +
            " " +
            (info.title || info.status),
        ),
      );
      builder.on("error", reject);
      builder.on("finish", resolve);
    });
  });
}

function build_redist_win() {
  return gulp.parallel(build_redist_zip, build_redist_exe);
}

function build_redist_zip() {
  return runAsync(async () => {
    const targetPath = `${REDIST_DIR}/${pkg.name}_${pkg.version}_win_${context.target.arch}.zip`;
    const fd = await fs.open(targetPath, "w");
    const archive = new ZipArchive();
    archive.pipe(fd.createWriteStream());
    archive.directory(context.appdir, `${pkg.name}-${pkg.version}`);
    await archive.finalize();
  });
}

function build_redist_exe() {
  const { arch } = context.target;

  const parameters = [
    // Extra parameters to replace inside the iss file
    `/Dversion=${pkg.version}`,
    `/Dchannel=${identity.channel}`,
    `/DarchName=${arch}`,
    `/DarchAllowed=${INNO_ARCH_ALLOWED[arch]}`,
    `/DarchInstallIn64bit=${INNO_ARCH_64BIT_MODE[arch]}`,
    `/DsourceFolder=${context.appdir}`,
    `/DtargetFolder=${REDIST_DIR}`,

    // Show only errors in console
    "/Q",

    // Script file to execute
    "assets/windows/installer.iss",
  ];

  return runAsync(
    new Promise((resolve, reject) =>
      innoSetup(parameters, {}, (err) => (err ? reject(err) : resolve())),
    ),
  );
}

function run_dev_client() {
  switch (context.target.platform) {
    case "android":
      return () =>
        runAsync(Promise.reject(Error("android dev client not supported")));

    case "linux":
    case "osx":
    case "win":
      return run_nwjs_dev_client;
  }
}

async function set_debug_flavor() {
  context.target.flavor = "debug";
}

function run_debug() {
  const tasks = [set_debug_flavor, build_app()];
  switch (context.target.platform) {
    case "android":
      tasks.push(run_debug_cordova);
      break;

    case "linux":
    case "osx":
    case "win":
      tasks.push(run_debug_nwjs);
      break;
  }

  return gulp.series(...tasks);
}

function run_debug_nwjs() {
  const exe = getNwjsExePath(context.target.platform);
  return new Promise((resolve, reject) =>
    child_process.execFile(`${context.appdir}/${exe}`, (err) =>
      err ? reject(err) : resolve(),
    ),
  );
}

function getNwjsExePath(platform) {
  switch (platform) {
    case "linux":
      return pkg.name;
    case "win":
      return `${pkg.name}.exe`;
    case "osx":
      return `${pkg.name}.app/Contents/MacOS/nwjs`;

    default:
      throw new Error(`Unsupported NW.js platform: ${platform}`);
  }
}

function run_nwjs_dev_client() {
  const { platform, arch } = context.target;

  return runAsync(
    nwbuild({
      mode: "run",
      platform,
      arch: NWJS_ARCH[arch],
      flavor: "sdk",
      version: NWJS_VERSION,
      cacheDir: NWJS_CACHE_DIR,
      glob: false,
      srcDir: ".",
      manifestUrl: NWJS_VERSION_MANIFEST,
    }),
  );
}

function run_debug_cordova() {
  return runAsync(cordova.run());
}

function cordova_copy_www() {
  return gulp
    .src(`${BUNDLE_DIR}/**`, { base: BUNDLE_DIR, follow: true })
    .pipe(gulp.dest(`${context.appdir}/www/`));
}

function cordova_resources() {
  return gulp
    .src("assets/android/**")
    .pipe(gulp.dest(`${context.appdir}/resources/android/`));
}

function cordova_include_www() {
  return gulp
    .src(`${context.appdir}/www/index.html`)
    .pipe(
      replace(
        "<!-- CORDOVA_INCLUDE cordova.js -->",
        '<script type="text/javascript" src="/cordova.js"></script>',
      ),
    )
    .pipe(gulp.dest(`${context.appdir}/www/`));
}

function cordova_copy_src() {
  return gulp
    .src([
      `cordova/**`,
      `!cordova/config_template.xml`,
      `!cordova/package_template.json`,
    ])
    .pipe(gulp.dest(context.appdir));
}

function cordova_rename_src_config() {
  return gulp
    .src("cordova/config_template.xml")
    .pipe(rename("config.xml"))
    .pipe(gulp.dest(context.appdir));
}

function cordova_rename_src_package() {
  return gulp
    .src("cordova/package_template.json")
    .pipe(rename("package.json"))
    .pipe(gulp.dest(context.appdir));
}

function cordova_packagejson() {
  return gulp
    .src(`${context.appdir}/package.json`)
    .pipe(
      jeditor({
        name: pkg.name,
        description: pkg.description,
        version: pkg.version,
        author: pkg.author,
        license: pkg.license,
      }),
    )
    .pipe(gulp.dest(context.appdir));
}

function cordova_configxml() {
  return gulp
    .src([`${context.appdir}/config.xml`])
    .pipe(replace("{{id}}", identity.androidId))
    .pipe(replace("{{name}}", identity.productName))
    .pipe(replace("{{description}}", pkg.description))
    .pipe(replace("{{author}}", pkg.author))
    .pipe(replace("{{version}}", pkg.version))
    .pipe(gulp.dest(context.appdir));
}

function cordova_deps() {
  return runAsync(
    new Promise((resolve, reject) =>
      child_process.exec(
        "pnpm install --prod --frozen-lockfile --node-linker=hoisted",
        { cwd: context.appdir },
        (err) => (err ? reject(err) : resolve()),
      ),
    ),
  );
}

function cordova_build() {
  return runAsync(async () => {
    const cwd = process.cwd();
    process.chdir(context.appdir);
    try {
      await cordova.platform("add", ["android"]);
      await cordova.build({
        platforms: ["android"],
        options: {
          release: context.target.flavor !== "debug",
          buildConfig: "build.json",
        },
      });
    } finally {
      process.chdir(cwd);
    }
  });
}

function build_redist_apk() {
  const { flavor } = context.target;
  const filename = `${pkg.name}_${pkg.version}_android.apk`;
  return gulp
    .src(
      `${context.appdir}/platforms/android/app/build/outputs/apk/${flavor}/app-${flavor}.apk`,
    )
    .pipe(rename(filename))
    .pipe(gulp.dest(REDIST_DIR));
}

function parseArgs() {
  const platforms = ["linux", "osx", "win", "android"];
  const arches = ["x86", "x86_64", "arm64"];

  const target = {
    platform: argv.platform ?? getHostPlatform(),
    arch: argv.arch ?? getHostArch(),
    flavor: argv.debug ? "debug" : "release",
  };

  if (target.platform) {
    assert(
      platforms.includes(target.platform),
      `unsupported platform: ${target.platform}`,
    );

    if (target.platform === "android") {
      target.arch = null;
    } else {
      assert(arches.includes(target.arch), `unsupported arch: ${target.arch}`);
    }
  }

  context.target = target;
}

function getHostPlatform() {
  return {
    linux: "linux",
    darwin: "osx",
    win32: "win",
  }[process.platform];
}

function getHostArch() {
  return {
    x64: "x86_64",
    arm64: "arm64",
    ia32: "x86",
  }[process.arch];
}

async function nop() {}

async function runAsync(fn) {
  try {
    await (typeof fn === "function" ? fn() : fn);
  } catch (err) {
    console.log(err);
    throw err;
  }
}
