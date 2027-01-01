# Release on merge

Merge the reviewed PR into main. GitHub Actions calculates the npm release plan,
builds the archives, tests them and publishes them. No local npm login, manual
workflow, pre-existing tag, release commit or second PR is required.

## One-time npm setup

In the package settings, configure a GitHub Actions trusted publisher:

- Organization or user: `jcendal`
- Repository: `nx-angular-generators-derived`
- Workflow filename: `release.yml`
- Environment name: leave blank. The publish job has no GitHub environment.
- Enable `Allow npm publish`. Leave `Allow npm dist-tag` off. Each archive sets
  its channel via `npm publish --tag`.

Complete the first publication within two days of setup. An expired connection
must be recreated. The publish job uses Node 24.24.0 with npm 11.21.3. See
[npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/). Retry only
a run that already uses the OIDC workflow. Rerunning an older commit keeps its
original authentication method.

## Picking a version and npm channel

The PR summary shows the proposed versions in the Angular generators build job.
The actual plan is recalculated against npm after merge.

- The first release creates the five channels in
  [angular-releases.json](angular-releases.json). The default npm tag latest
  remains on its current version.
- Subsequent generator code changes advance the patch on each existing channel.
  For prereleases the prerelease counter advances instead.
- To override automatic versioning, edit the desired row in the same PR. For
  example, `{"angular":21,"version":"2.4.0-beta.3","tag":"beta"}` builds for
  Angular 21, publishes version 2.4.0-beta.3 and moves beta. A change only to
  this file selects only the changed rows for publication. Use an unused exact
  SemVer and a valid npm dist-tag. The version field is the last explicit
  request. Subsequent automatic bumps live in npm and Git releases. Changing
  channels does not remove earlier tags. Naming latest explicitly opts into
  moving the default install channel.
- A docs-only or tests-only PR runs checks without publishing.

## Checks and recovery

Pull requests get read-only permissions. Each tested artifact includes the
commit SHA, Angular profile and npm channel. The main push runs once per
relevant update. The 11 consumers install those exact archives, covering Angular
18–22. Only the publish job on main receives `id-token: write`. It uses npm
Trusted Publishing from the runner's temporary directory, outside the project
npm configuration. The final job creates Git tags and GitHub Releases with the
built commit and SHA-512 digests.

The release job checks all candidate digests and current npm tags before
publishing. npm can accept an upload several minutes before the package is
available. The job waits up to 30 minutes per version, polling at 5, 10, 20 and
then 30 second intervals. It checks the tag, commit, registry integrity and
downloaded archive before advancing. These polls never repeat the upload. A
conflicting digest, commit or tag stops the job immediately.

If the timeout expires after npm accepted an upload, check the package status in
npm. Wait for the version and tag to appear before rerunning failed jobs on the
same commit. Do not start a new release while processing is pending. Already
published packages with matching versions, commit, channel and digest are
skipped. A conflicting version or tag stops the job. Inspect the registry before
retrying. Never overwrite an existing version or tag belonging to a different
commit. The npm and GitHub services are separate, so a failed run may have
completed only some publications. If only release creation fails, rerun failed
jobs while the build artifact remains available.

Only merge trusted changes to publishing code. Protect main against direct
pushes. A direct push to main with release inputs also triggers publication. The
npm publisher must be allowed to publish this package non-interactively.
