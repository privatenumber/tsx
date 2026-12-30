# Platform policy evidence

Collected 2026-11-04 for the [platform-policy proposal](../../../../../../notes/tsx/platform-policy.md). These are registry counts and GitHub records, not compiler or user telemetry. `SHA256SUMS` preserves all files in this directory except itself.

## Downloads

Every `esbuild__*.json` file is the raw response for one of `esbuild@0.28.0`'s 26 optional packages. Dates are fixed at 2026-10-01 through 2026-10-31 inclusive. Counts include all versions of that platform package. The collection used six concurrent requests. No package was installed.

Save as `reproduce.mjs` in a new empty directory and run `node reproduce.mjs` (Node 22+). Rerunning on 2026-11-06 reproduced all 26 retained files byte for byte:

```js
import fs from 'node:fs';

const manifest = await (await fetch('https://registry.npmjs.org/esbuild/0.28.0')).json();
for (const name of Object.keys(manifest.optionalDependencies)) {
	const response = await fetch(`https://api.npmjs.org/downloads/point/2026-10-01:2026-10-31/${name}`);
	fs.writeFileSync(`${name.replace('/', '__').replace(/^@/, '')}.json`, Buffer.from(await response.arrayBuffer()));
}
```

## Issues and discussions

`issues-<term>.json` records this query for each term: `NetBSD`, `OpenBSD`, `AIX`, `SunOS`, `ia32`, `WASM`, `FreeBSD`, `Alpine`, `musl`, `Termux`, `WebAssembly`, and `32-bit`. The REST endpoint includes issues and PRs and both open and closed records. Each result was below 100 and reported `incomplete_results: false`.

```sh
gh api -X GET search/issues -f 'q=repo:privatenumber/tsx NetBSD in:title,body,comments' -f per_page=100 --jq '{total_count,incomplete_results,items:[.items[]|{number,title,html_url,state,pull_request}]}'
gh api graphql -f 'query={repository(owner:"privatenumber",name:"tsx"){hasDiscussionsEnabled discussions(first:100){totalCount nodes{number title url}}}}' --jq .
```

`discussions.json` records disabled discussions and zero accessible discussions. `issue-<number>.json` retains the bodies and comments read to distinguish platform reports from incidental terms. The query works for both issue and PR numbers:

```sh
gh issue view 44 -R privatenumber/tsx --json number,title,body,url,comments --jq '{number,title,body,url,comments:[.comments[]|{body,url}]}'
gh api repos/privatenumber/tsx/pulls/677 --jq '{number,html_url,aix_mentions:(.body|split("\n")|map(select(test("AIX|aix"))))}'
```

The AIX-only excerpt avoids retaining an unrelated full Node changelog. Duplicate occurrences across queries do not count as distinct reports.

## CI

The two `public-*-workflow.txt` files preserve `.github/workflows/test.yml` and `release.yml` at public commit `4473971f4b3261de253209b148d8fdc43269fcc4`. `ci-run.json` and `ci-jobs.json` identify the latest successful public Test run returned by the query, not a successful run of the current branch.

```sh
gh api 'repos/privatenumber/tsx/contents/.github/workflows/test.yml?ref=4473971f4b3261de253209b148d8fdc43269fcc4' --jq .content | base64 -d
gh run list -R privatenumber/tsx --workflow test.yml --status success --limit 1 --json databaseId,headSha,createdAt,url --jq .
gh api repos/privatenumber/tsx/actions/runs/35489237575 --jq '{id,html_url,head_sha,created_at,conclusion,path}'
gh api repos/privatenumber/tsx/actions/runs/35489237575/jobs --jq '{total_count,jobs:[.jobs[]|{id,name,conclusion,labels,runner_name,runner_group_name,html_url}]}'
gh run view 35489237575 -R privatenumber/tsx --job 106027187909 --log
gh run view 35489237575 -R privatenumber/tsx --job 106027187939 --log
```

Observed log excerpts (full logs are not retained):

```text
Linux:   Image: ubuntu-24.04
Linux:   Acquiring 24.15.0 - x64 ... node-24.15.0-linux-x64.tar.gz
Windows: Microsoft Windows Server 2025
Windows: Image: windows-2025-vs2026
Windows: Acquiring 24.15.0 - x64 ... node-24.15.0-win32-x64.7z
```

Run `shasum -a 256 -c SHA256SUMS` in this directory to verify retained evidence. Re-querying historical counts or GitHub records can return changed data; the checksums identify the evidence used for this proposal.

## Revision 3 sources

Three additional release/lifecycle references were collected before the Node-floor decision and paper checks:

| File | Repository / revision / source |
| --- | --- |
| `runner-images-source.txt` | `actions/runner-images` / `7bd6abcc2268f92fea54cb38fe020bd414e29ff7` / `README.md` |
| `node-docker-source.txt` | `nodejs/docker-node` / `14b1d124e21d312c46b30db98985ab7e58a89594` / `README.md` |
| `node-release-schedule.json` | `nodejs/Release` / `6065a837c0c151577f449c666fec019069ffba77` / `schedule.json` |

Reproduce each with `gh api 'repos/OWNER/REPO/contents/PATH?ref=REVISION' --jq .content | base64 -d`. The current runner inventory lists `macos-26-intel`; the macOS 14 retirement does not retire every Intel runner. These sources document availability and support policy, not newly executed CI jobs.
