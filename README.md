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

await repoBuildService.initializeRepository(); // once, for a new repository
await repoBuildService.update();               // after every change to the mods
```

`initializeRepository()` refuses to run on a repository that already has `.a3s/serverinfo` (also one built by
ArmA3Sync): starting over at revision 0 would hide updates from players. `update()` needs an initialized repository.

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
