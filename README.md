[![tests](https://github.com/gruppe-adler/node-arma3sync-lib/actions/workflows/nodejs.yml/badge.svg)](https://github.com/gruppe-adler/node-arma3sync-lib/actions/workflows/nodejs.yml)
[![codecov](https://codecov.io/gh/gruppe-adler/node-arma3sync-lib/branch/master/graph/badge.svg)](https://codecov.io/gh/gruppe-adler/node-arma3sync-lib)


# node-arma3sync-lib

Read and write [Arma3Sync](svn://www.sonsofexiled.fr/repository/ArmA3Sync/trunk) `.a3s` config data using JavaScript.

```ts
const a3s = new A3sDirectory('/my/repo/path/.a3s/')
a3s.getEvents().then(events => { /*pure awesome*/});

```

## Building a repository

```ts
import {repoBuildService} from 'arma3sync-lib';

await repoBuildService.update(); // after every change to the mods
```

Like ArmA3Sync's "Build": the first build of a folder without `.a3s` files is revision 1, later builds continue from
`.a3s/serverinfo` (also in repositories built by ArmA3Sync), and `.a3s/autoconfig` is rewritten from `publicURL` and
`repoName` every time. Favorite servers, login, timeouts and SSL validation in an existing autoconfig are kept.
`initializeRepository()` is no longer needed; it only writes the autoconfig.

## Installing from GitHub

Every [release](https://github.com/gruppe-adler/node-arma3sync-lib/releases) has the built package attached:

```
npm install https://github.com/gruppe-adler/node-arma3sync-lib/releases/download/<tag>/arma3sync-lib-<version>.tgz
```

Installing from the repository works too. `dist/` is not in the repository, so
`npm install github:gruppe-adler/node-arma3sync-lib#<tag>` builds it with the `prepare` script (TypeScript only,
without running the tests).

## Requirements

Building a repository (`RepoBuildService`, `ZSyncGenerationService`) runs `zsyncmake`, so it has to be on the `PATH`
(package `zsync` on most Linux distributions).

## Configuration

Currently uses [config](https://www.npmjs.com/package/config) and expects this config structure to exist:

```js
{
  "arma3sync-lib": {
    "publicURL": "", // public repository URL, ex. `http://mods.my-clan.com/`
    "repoName": "", // repository name
    "repoPath": "", // file path to the repository, ex. `/var/lib/a3s/mods`
    "hashConcurrency": 4, // optional: max number of files hashed at the same time, defaults to UV_THREADPOOL_SIZE, or 4 if unset
    "zsyncConcurrency": 8 // optional: max number of parallel zsyncmake processes, defaults to number of CPUs
  }
}
```

## Releasing

1. Bump the version: `npm version <major|minor|patch> --no-git-tag-version`, commit and merge it to `master`.
2. Tag the merge commit with the version and push the tag: `git tag 2.0.0 && git push origin 2.0.0`
   (a `v` prefix works too).

The [release workflow](.github/workflows/release.yml) then builds and tests the package and creates a GitHub
release with the packed package and notes generated from the commit messages by [git-cliff](https://git-cliff.org)
([cliff.toml](cliff.toml)). Commits following [Conventional Commits](https://www.conventionalcommits.org)
(`feat:`, `fix:`, ...) are grouped by type. Tags with a suffix such as `2.1.0-beta.1` become prereleases.

Publishing to npm is off. To turn it on, add a trusted publisher for this repository on npmjs.com (workflow
`release.yml`, environment `npm`) and set the repository variable `NPM_PUBLISH` to `true`. Prereleases are then
published under the `next` dist-tag.
