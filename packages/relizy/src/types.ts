import type { BumpReleaseType, CommitlintBuiltInRules, CommitlintChangelogLinter, CommitlintCommit, CommitlintCustomRuleOutcome, CommitlintRuleConfig, CommitlintRuleLevel, CommitlintRuleName, CommitlintRulesConfig, CommitlintCustomRule as CoreCommitlintCustomRule, CommitlintCustomRuleContext as CoreCommitlintCustomRuleContext, GitCommit, GitCommitAuthor, GitIdentity, GitProvider, PackageBase, PackageManager, PrivatePackages, RawGitCommit, ReadPackage, Reference, RegistryTarget, RepoConfig, SemverBumpType, StagedEntry, StagedPublishing, TrustedPublisherSource, TrustResult, WebAuthHandler } from '@relizy/core'
import type { CallSettings, LanguageModel } from 'ai'
import type { ReleaseOverview, ReleaseReport, RelizyConfigOverrides, ResolvedRelizyConfig, RootPackage } from './core'
import type { ApproveStepPackage, RelizyEventListener } from './core/events'

export type VersionMode = 'unified' | 'independent' | 'selective'

/**
 * Log level of relizy (the `LogLevel` of `@maz-ui/node`)
 */
export type RelizyLogLevel = 'silent' | 'error' | 'warning' | 'normal' | 'default' | 'debug' | 'trace' | 'verbose'

/**
 * COMMIT TYPES, declared in `@relizy/core`
 */
export type { CommitlintBuiltInRules, CommitlintChangelogLinter, CommitlintCommit, CommitlintCustomRuleOutcome, CommitlintRuleConfig, CommitlintRuleLevel, CommitlintRuleName, CommitlintRulesConfig, GitCommit, GitCommitAuthor, RawGitCommit, Reference, SemverBumpType }

/**
 * PACKAGE, REPOSITORY AND REGISTRY TYPES, declared in `@relizy/core`
 */
export type { BumpReleaseType, GitIdentity, GitProvider, PackageBase, PackageManager, PrivatePackages, ReadPackage, RegistryTarget, RepoConfig, StagedPublishing }

/**
 * OTHERS
 */

export interface PublishResponse {
  publishedPackages: PackageBase[]
}

export interface BumpResultTruthy {
  /**
   * Old version
   */
  oldVersion?: string
  /**
   * New version
   */
  newVersion?: string
  /**
   * Tag name
   */
  fromTag?: string
  /**
   * Root package
   */
  rootPackage?: RootPackage
  /**
   * Bumped packages
   */
  bumpedPackages: (PackageBase & {
    oldVersion: string
  })[]
  /**
   * Bumped
   */
  bumped: true
  /**
   * Result of each version group that bumped, when `monorepo.groups` is set.
   * The other fields then aggregate them: `bumpedPackages` lists the packages
   * of every group, `newVersion`, `oldVersion`, `fromTag` and `rootPackage`
   * come from the `unified`/`selective` group (if it bumped).
   */
  groups?: GroupBumpResult[]
}

export interface GroupBumpResult extends Omit<BumpResultTruthy, 'groups'> {
  /**
   * Name of the version group
   */
  name: string
  /**
   * Title of the version group (`title`, else `name`)
   */
  title: string
  /**
   * Version mode of the version group
   */
  versionMode: VersionMode
}
export interface BumpResultFalsy {
  /**
   * Bumped
   */
  bumped: false
}
export type BumpResult = BumpResultTruthy | BumpResultFalsy

/**
 * A package of the bump plan, as `onConfirm` receives it
 */
export interface ConfirmPlanPackage {
  name: string
  /**
   * Directory of the package, relative to the project (`.` for the root)
   */
  path: string
  /**
   * A private package is versioned, never published
   */
  private: boolean
  oldVersion: string
  newVersion: string
  /**
   * The git tag the release creates for it: its own tag in an `independent` set, the one of the
   * repository otherwise. None when the run creates no tag (`relizy bump`, `release.gitTag: false`, canary)
   */
  tag?: string
  /**
   * Name of its version group, with `monorepo.groups`
   */
  group?: string
  /**
   * Why it is bumped: its commits, a bumped dependency, the graduation of its prerelease
   */
  reason?: 'commits' | 'dependency' | 'graduation'
}

/**
 * The versions a bump is about to write, computed with nothing written yet: what `onConfirm` validates
 */
export interface ConfirmPlan {
  /**
   * The command run: `release`, or `bump`
   */
  command: 'release' | 'bump'
  /**
   * Nothing will be written, whatever the answer
   */
  dryRun: boolean
  /**
   * The profile applied, none without one
   */
  profile?: string
  /**
   * A canary release: published under its own dist-tag, never committed
   */
  canary: boolean
  /**
   * Every package the run bumps, every version group together
   */
  packages: ConfirmPlanPackage[]
}

/**
 * What the registry asks a one-time password for, as `onOtp` receives it. A publish asks it once
 * per registry and reuses it for the next packages; an approval, a rejection or a trust setup asks it
 * once for its whole batch, never reusing the one of the publish
 */
export interface OtpRequest {
  /**
   * The registry asking for it (`https://registry.npmjs.org/`)
   */
  registry: string
  /**
   * The package being published
   */
  packageName?: string
  /**
   * What the code is for: `publish`, `approve` (staged versions), `reject` (staged versions), `trust`
   * (trusted publishers). Absent for a publish of relizy before 2.5
   */
  purpose?: 'publish' | 'approve' | 'reject' | 'trust'
  /**
   * The versions (or packages) the code covers, for a batch
   */
  count?: number
}

/**
 * A question relizy asks an application instead of the prompt of the terminal (`onPrompt`): never
 * the validation of the bump plan, which stays `onConfirm`. Answer `true` to go on; `false` (or no
 * handler without terminal) is the safe answer: nothing approved, rejected, revoked or written
 */
export interface AppPrompt {
  /**
   * - `approve-staged`: approve the staged versions with one 2FA
   * - `reject-staged`: reject the staged versions (final)
   * - `replace-trust`: revoke and recreate trusted publisher configurations that differ
   * - `write-config`: write the `publish.staged` value `relizy trust` proposes (`detail` holds the diff)
   */
  kind: 'approve-staged' | 'reject-staged' | 'replace-trust' | 'write-config'
  items: Array<{
    name: string
    version?: string
    stageId?: string
    detail?: string
  }>
}

/**
 * The options of `stage()`: list, approve or reject the staged versions of the packages of the project
 */
export interface StageOptions {
  /** `list` (read-only), `approve` or `reject` (final) */
  action: 'list' | 'approve' | 'reject'
  /**
   * Only these packages, by name. Without them nor `all`: `list` lists every public package of the
   * project, `approve` and `reject` ask in an interactive terminal (all checked) and fail without one
   */
  packages?: string[]
  /** Every staged version of the public packages of the project */
  all?: boolean
  /** The 2FA code, else asked through `onOtp` or the terminal */
  otp?: string
  /**
   * Show what would be done: npm is never called, nor `onOtp`
   * @default false
   */
  dryRun?: boolean
  /** Gives the 2FA code (`purpose: 'approve'` or `'reject'`) once npm needs one it cannot get on the web, once for the batch */
  onOtp?: (request: OtpRequest) => string | Promise<string>
  /** Confirms the rejection (`reject-staged`): without it and without terminal, nothing is rejected */
  onPrompt?: (request: AppPrompt) => boolean | Promise<boolean>
  /**
   * Shows the web 2FA page of npm to the person (security key, passkey, or a code typed on the page), for
   * the publish and the approval: the run goes on once validated. Checking "skip 2FA for the next 5 minutes"
   * on the page, when npm offers it, covers the whole batch. Without it, the CLI opens the page in the browser
   */
  onWebAuth?: WebAuthHandler
  /** Receives the progress of the run, as typed events */
  onProgress?: RelizyEventListener
  /** Name of the config file to use (`relizy.<name>.config.ts`) */
  configName?: string
  /** Config already resolved by `loadRelizyConfig()` */
  config?: ResolvedRelizyConfig
  /** Profile to apply */
  profile?: string
  /** Log level */
  logLevel?: RelizyLogLevel
}

/** What `stage()` did */
export interface StageResponse {
  action: StageOptions['action']
  /** The staged versions of the packages (`list`), or the ones selected (`approve`, `reject`) */
  staged: StagedEntry[]
  /** One result per version approved or rejected */
  results: ApproveStepPackage[]
}

/** The options of `trust()`: the npm trusted publishers of the packages of the project */
export interface TrustOptions {
  /** Only these packages, by name; every public package of the project otherwise */
  packages?: string[]
  /** Every public package of the project (the default) */
  all?: boolean
  /** Revoke and recreate the configurations of the workflow that differ, after a confirmation (`replace-trust`) */
  replace?: boolean
  /** The release workflow file, instead of the ones found (`.github/workflows/release.yml`) */
  file?: string
  /** GitHub repository, `owner/repo`, instead of the git remote */
  repo?: string
  /** GitLab project, `group/project`, instead of the git remote */
  project?: string
  /** The environment of the job, instead of the one read in the workflow */
  env?: string
  /** A CircleCI pipeline written by hand: its identifiers (not read from the files) */
  circleci?: { orgId: string, projectId: string, pipelineDefinitionId: string, vcsOrigin: string, contextIds?: string[] }
  /** The 2FA code, else asked through `onOtp` or the terminal */
  otp?: string
  /** Answer yes to the confirmations (replace, write the config) */
  yes?: boolean
  /** Show what would be set up: npm is never called */
  dryRun?: boolean
  /** Gives the 2FA code (`purpose: 'trust'`), once for the packages */
  onOtp?: (request: OtpRequest) => string | Promise<string>
  /** Confirms the replacements (`replace-trust`) and the write of `publish.staged` (`write-config`) */
  onPrompt?: (request: AppPrompt) => boolean | Promise<boolean>
  /**
   * Shows the web 2FA page of npm to the person (security key, passkey, or a code typed on the page), for
   * the publish and the approval: the run goes on once validated. Checking "skip 2FA for the next 5 minutes"
   * on the page, when npm offers it, covers the whole batch. Without it, the CLI opens the page in the browser
   */
  onWebAuth?: WebAuthHandler
  /** Receives the progress of the run, as typed events */
  onProgress?: RelizyEventListener
  /** Name of the config file to use (`relizy.<name>.config.ts`) */
  configName?: string
  /** Config already resolved by `loadRelizyConfig()` */
  config?: ResolvedRelizyConfig
  /** Profile to apply */
  profile?: string
  /** Log level */
  logLevel?: RelizyLogLevel
}

/** A trusted publisher configuration a dry run of `trust()` would set up */
export interface PlannedTrustedPublisher {
  /** The workflow (and its environment) or the pipeline npm would trust */
  source: TrustedPublisherSource
  /** Direct publish allowed */
  allowPublish: boolean
  /** Staged publish allowed */
  allowStagePublish: boolean
}

/** The outcome of `trust()` for one package */
export interface TrustPackageResult extends Omit<TrustResult, 'status'> {
  /** `planned` in a dry run: npm only gives the configurations of a package with a 2FA, they are not read */
  status: TrustResult['status'] | 'planned'
  /** What a dry run would set up: an existing configuration would be kept */
  planned?: PlannedTrustedPublisher[]
}

/** What `trust()` did */
export interface TrustResponse {
  /** One result per package: `created`, `exists`, `differs`, `replaced`, `missing` or `failed`, and in a dry run `planned` or `missing` */
  results: TrustPackageResult[]
  /** The `publish.staged` the configurations ask for, when it differs from the config */
  proposedStaged?: StagedPublishing
  /** The proposed value was written in the config file */
  configWritten: boolean
  /** The packages set up now with no release pending: their configuration expires without a first publish within 2 days */
  expiring: string[]
}

export interface PostedRelease {
  /**
   * Release name
   */
  name: string
  /**
   * Release tag
   */
  tag: string
  /**
   * Is prerelease
   */
  prerelease: boolean
  /**
   * Release version
   */
  version: string
}

export interface SocialNetworkResult {
  /**
   * Social platform name (e.g., 'twitter', 'slack')
   */
  platform: string
  /**
   * Whether the post was successful
   */
  success: boolean
  /**
   * Error message if the post failed
   */
  error?: string
  /**
   * The post, when the platform gives it (Twitter)
   */
  url?: string
  /**
   * Why nothing was posted on the platform (`prerelease` with `onlyStable`, `nothing to announce`)
   */
  skipped?: string
}

export interface SocialResult {
  /**
   * Results for each social platform
   */
  results: SocialNetworkResult[]
  /**
   * Whether any of the social posts had errors
   */
  hasErrors: boolean
}

export interface ProviderReleaseResult {
  /**
   * Detected Git provider
   */
  detectedProvider: GitProvider
  /**
   * Posted releases
   */
  postedReleases: PostedRelease[]
  /**
   * Error message if provider release failed
   */
  error?: string
}

export type PrCommentMode = 'append' | 'update' | 'recreate'

export interface MergePreviewConfig {
  /**
   * Post the merge preview as a comment of the pull request, updated at each
   * run (`relizy merge-preview --no-comment` disables it)
   * @default true
   */
  comment?: boolean
  /**
   * Set the commit status `relizy/merge-preview` on the last commit of the
   * pull request: failed when the release of the merge would fail, success
   * with the released versions (`--check` and `--no-check` override it). Off
   * by default: the job of the merge preview already fails when the release
   * would fail, require the job in the protection of the branch. `auto` sets
   * it on GitHub only: on GitLab, a commit status would fail the pipeline a
   * second time
   * @default false
   */
  check?: 'auto' | boolean
  /**
   * Lint the commits of the pull request (and the commit of its squash merge)
   * with `relizy commitlint`: `auto` when the project uses it, a `commitlint`
   * option in its config or a commit-msg hook running `relizy commitlint`.
   * The commits failing it are warnings, they never fail the check: the
   * release does not lint the commits, and it is too late to reword them.
   * Off by default: run `relizy commitlint` in its own job to fail on them
   * (`--commitlint` and `--no-commitlint` override it)
   * @default false
   */
  commitlint?: 'auto' | boolean
  /**
   * Whether the merge squashes the commits of the pull request into one, its
   * title: `auto` reads it from GitHub (auto-merge, merge methods of the
   * repository) or GitLab (squash option of the merge request), and computes
   * both when only the merge will tell
   * @default 'auto'
   */
  squash?: 'auto' | boolean
}

export interface PrCommentConfig {
  /**
   * PR comment mode: `update` edits the previous comment, `append` adds one at
   * each run, `recreate` adds one and deletes the previous, to keep a single
   * comment at the bottom of the conversation
   * @default 'update'
   */
  mode?: PrCommentMode
}

/**
 * How a branch gets the release: `push` merges and pushes it, `pull-request`
 * opens a pull request (merge request on GitLab) from the released branch
 */
export type SyncMode = 'push' | 'pull-request'

/** Where the releases of a branch are merged */
export interface SyncRule {
  /**
   * The released branch: a name (`main`) or a glob (`release/*`, `*` stops at
   * `/`, `**` does not)
   */
  from: string
  /**
   * The branches a release of `from` is merged into, by name, e.g. `['develop']`
   */
  to: string[]
  /**
   * Override of `sync.mode` for this rule
   */
  mode?: SyncMode
  /**
   * Override of `sync.message` for this rule
   */
  message?: string
}

export interface SyncConfig {
  /**
   * Where each released branch is merged after the release (`relizy release`,
   * once the release commit is pushed) or with `relizy sync`: the rules whose
   * `from` matches the released branch give the branches to merge it into, e.g.
   * `[{ from: 'main', to: ['develop'] }]`. A release of a branch that no rule
   * matches (a beta of `develop`, a canary of a feature branch) syncs nothing.
   * The released branch is never merged into itself.
   * @default []
   */
  rules?: SyncRule[]
  /**
   * How the branches get the release, unless their rule sets it.
   * `push`: merge the released branch into each branch and push it (a fast-forward
   * when the branch has nothing of its own), nothing is pushed on a conflict.
   * `pull-request`: open a pull request (merge request on GitLab) from the released
   * branch into each branch, or reuse the open one, for protected branches
   * @default 'push'
   */
  mode?: SyncMode
  /**
   * Message of the merge commit (`push`), title of the pull request (`pull-request`),
   * unless their rule sets it. Available variables: {{source}} (the released branch),
   * {{target}} (the branch merged into), {{tags}} (the tags of the release, comma-separated)
   * @default 'chore(release): sync {{target}} with {{source}}'
   */
  message?: string
}

/**
 * What the sync did to a branch: `merged` (a merge commit), `fast-forward` (the branch
 * had nothing of its own), `up-to-date` (it already has the release), `pull-request`
 * (opened, or the open one reused), `conflict` (nothing pushed) or `failed`
 */
export type SyncBranchStatus = 'merged' | 'fast-forward' | 'up-to-date' | 'pull-request' | 'conflict' | 'failed'

/** A branch the released branch is merged into */
export interface SyncBranchResult {
  branch: string
  /** How the branch gets the release */
  mode: SyncMode
  status: SyncBranchStatus
  /** The commit pushed to the branch (not in dry-run) */
  commit?: string
  /** The pull request (merge request on GitLab) */
  pullRequest?: { number: number, url: string, existing: boolean }
  /** The files in conflict */
  conflicts?: string[]
  /** Why it failed, or how to merge by hand after a conflict */
  reason?: string
}

/** The outcome of the sync of the branches (`relizy sync`, the `sync` step of `relizy release`) */
export interface SyncResult {
  /** The released branch, merged into the others */
  source: string
  /** A simulation: the merges are computed, nothing is pushed nor opened */
  dryRun: boolean
  branches: SyncBranchResult[]
}

export type PrCommentStatus = 'success' | 'no-release' | 'failed'

export interface ReleaseContext {
  /**
   * Release status
   */
  status: PrCommentStatus
  /**
   * Bump result (available when status is 'success')
   */
  bumpResult?: BumpResultTruthy
  /**
   * Git tags created during release
   */
  tags?: string[]
  /**
   * Error message (available when status is 'failed')
   */
  error?: string
  /**
   * The report of the release so far (`relizy release`): the comment is its
   * summary, as the summary of the terminal and of the GitHub Actions run
   */
  report?: ReleaseReport
  /**
   * The commit the release started from, before its release commit: when the
   * branch has no open pull request (a release run after a merge), the pull
   * request of this commit is commented
   */
  sha?: string
}

export interface MonorepoConfig {
  /**
   * Version mode for the monorepo. Required unless `groups` is set.
   */
  versionMode?: VersionMode
  /**
   * Glob pattern matching for packages to bump. Required unless `groups` is set.
   */
  packages?: string[]
  /**
   * Version groups released together in a single run, each with its own
   * version mode (e.g. a `selective` group for most packages and an
   * `independent` group for packages with their own version line). Replaces
   * `versionMode` and `packages`, which cannot be set with it.
   *
   * Every package belongs to one group. When a package is matched by several
   * groups, the group listing its exact path (no glob) wins; any other overlap
   * is an error. At most one group can use the `unified` or `selective` mode:
   * it owns the root `package.json` version and the repository tags.
   */
  groups?: VersionGroup[]
  /**
   * Glob patterns (relative to `cwd`, POSIX separators) of package directories
   * to ignore - matched the same way as `packages`. Ignored packages are
   * excluded from bump, changelog, publish, provider-release and pr-comment.
   *
   * In `unified`/`selective` mode, the root version bump only counts the
   * commits of the released packages: a commit changing only ignored packages,
   * private packages left out by `privatePackages` or files outside every
   * package (CI, scripts) does not bump the repository. The root changelog
   * lists the commits of the released packages and the ones changing files
   * outside every package.
   * @default []
   */
  ignored?: string[]
  /**
   * What relizy does with the private packages of the workspace (`"private": true`
   * in their package.json):
   * - `ignore`: they are left out of the release
   * - `release`: they are released as the other packages (bump, changelog, tag,
   *   GitHub/GitLab release, PR comment), but never published to the registry
   *
   * A project without workspace packages (a private app) is released, private or not.
   * @default 'ignore'
   */
  privatePackages?: PrivatePackages
  /**
   * Package directories moved or renamed, as `old path: new path` (relative to
   * `cwd`, POSIX separators, no glob). The commits that changed the old
   * directory belong to the package, so its changelog and its bump keep the
   * commits made before the move.
   *
   * Relizy already detects the moves whose `package.json` git sees as renamed
   * (`git mv`) and that keep their package name: this option is for the moves
   * it cannot see, e.g. a `package.json` rewritten or a package renamed in the
   * commit of the move, or a commit moving more files than the rename detection
   * of git handles (`diff.renameLimit`). Chains
   * are followed (`a: b` then `b: c`). The entries can be removed once a
   * release includes the move.
   * @default {}
   */
  movedPackages?: Record<string, string>
}

export interface VersionGroup {
  /**
   * Name of the group, used in logs and to target it with `--group <name>`.
   */
  name: string
  /**
   * Name of the group in the outputs of a release: bump confirmation, social
   * posts, PR comment and release summary.
   * @default name
   */
  title?: string
  /**
   * Version mode of the packages of this group.
   */
  versionMode: VersionMode
  /**
   * Glob patterns (relative to `cwd`) of the package directories of this group.
   */
  packages: string[]
  /**
   * Glob patterns of package directories to ignore in this group, on top of
   * `monorepo.ignored`.
   * @default []
   */
  ignored?: string[]
  /**
   * Bump options of this group, overriding the global `bump` ones.
   */
  bump?: Pick<BumpConfig, 'capZeroMajor' | 'dependencyTypes' | 'dependents'>
  /**
   * Changelog options of this group, overriding the global `changelog` ones.
   */
  changelog?: Pick<ChangelogConfig, 'rootChangelog' | 'includeCommitBody' | 'groupByPr'>
  /**
   * Release steps of this group, overriding the global `release` ones:
   * `providerRelease: false` creates no provider release for its packages,
   * `social: false` leaves the group out of the social posts.
   */
  release?: Pick<ReleaseConfig, 'providerRelease' | 'social'>
  /**
   * AI options of this group, overriding the global `ai` ones, e.g.
   * `{ providerRelease: { enabled: false } }` to create the provider releases
   * of the group without AI.
   */
  ai?: Pick<AIConfig, 'changelog' | 'providerRelease'>
}

export type ConfigType = {
  /**
   * Title
   */
  title: string
  /**
   * Semver bump type
   */
  semver?: SemverBumpType
} | boolean

export interface BumpConfig {
  /**
   * Release type (e.g. 'major', 'minor', 'patch', 'prerelease', 'prepatch', 'preminor', 'premajor')
   * @default 'release'
   */
  type?: BumpReleaseType
  /**
   * Prerelease identifier (e.g. 'beta', 'alpha')
   */
  preid?: string
  /**
   * Custom suffix for prerelease versions - replace the last .X with .suffix (e.g. 1.0.0-beta.0 -> 1.0.0-beta.suffix), as `--suffix`
   */
  suffix?: string
  /**
   * Check if there are any changes to commit before bumping.
   * @default true
   */
  clean?: boolean
  /**
   * Dependency fields whose internal dependencies bump the package (a patch):
   * when its published range rejects their new version, or on every bump of
   * them, see `dependents`.
   *
   * `peerDependencies` is not included by default: a package is bumped only when
   * the range of its peer dependency rejects the new version, see `outOfRangePeers`.
   * @default ['dependencies']
   */
  dependencyTypes?: ('dependencies' | 'devDependencies' | 'peerDependencies')[]
  /**
   * When a package is bumped because of an internal dependency listed in one of
   * the `dependencyTypes` fields:
   * - `out-of-range`: only when the range it was published with rejects the new
   *   version of the dependency (`workspace:*` on every bump, `workspace:^` on a
   *   major, a minor in `0.x` or a prerelease). A specifier that is not a semver
   *   range (`catalog:`, `link:`, `npm:`...) counts as out of range. The range
   *   is read from its `package.json` at its last release, as for `outOfRangePeers`.
   * - `always`: on every bump of the dependency, e.g. for a package that
   *   bundles its dependency.
   * @default 'out-of-range'
   */
  dependents?: 'out-of-range' | 'always'
  /**
   * Skip confirmation prompt about bumping packages
   * @default false
   */
  yes?: boolean
  /**
   * Cap commit-detected `major` bumps to `minor` while the current version is
   * in the `0.x.y` range (semver §4, initial development), so a breaking change
   * does not graduate a `0.x` package to `1.0.0` automatically.
   *
   * Set to `false` to opt out: a breaking commit then bumps `0.x.y` straight to
   * `1.0.0`. This only affects **commit-based** detection; explicit CLI release
   * types (`--major`, `--premajor`, …) are never capped. Once the package
   * reaches `1.x`, this option is a no-op.
   * @default true
   */
  capZeroMajor?: boolean
  /**
   * What to do with a package that is not bumped while the range of one of its
   * peer dependencies, as published, does not accept the new version of that
   * dependency: `workspace:*` is published as the exact version, so any new
   * version is out of its range; `workspace:^` only on a major, or on a
   * prerelease (npm rejects `6.20.0-beta.0` for `^6.19.1`). Its consumers would
   * get peer dependency errors (npm) or warnings (pnpm).
   *
   * The published range is read from the `package.json` of the package at its
   * last release (its last tag): a peer dependency added since then rejects
   * nothing (no consumer has it), a range changed since then is checked as it
   * was published, and a package never released has nothing out of range.
   *
   * - `bump`: bump the package, so it is released with an up-to-date range: a
   *   patch, or a major when the dependency makes a breaking change. The packages
   *   outside of the release (e.g. not in the targeted `--group`) are reported
   *   with a warning.
   * - `warn`: only warn before publishing.
   * - `error`: fail the release before publishing.
   *
   * Whatever this option, a package released while its peer dependency makes a
   * breaking change its published range rejects is bumped as for a breaking
   * commit (`capZeroMajor` applies). In `unified`/`selective` mode, a peer
   * dependency of another version group gives that bump to the root version.
   *
   * Independent of `dependencyTypes`, which bumps the dependents on every bump
   * of their dependencies (or only out of range, see `dependents`).
   * @default 'bump'
   */
  outOfRangePeers?: 'bump' | 'warn' | 'error'
}

export interface BumpOptions extends BumpConfig {
  /**
   * Run without side effects
   * @default false
   */
  dryRun?: boolean
  /**
   * Use custom config
   */
  config?: ResolvedRelizyConfig
  /**
   * Set log level
   */
  logLevel?: RelizyLogLevel
  /**
   * Bump all packages even if there are no commits
   * @default false
   */
  force?: boolean
  /**
   * Custom config file name (e.g. `relizy.standalone` for `relizy.standalone.config.ts`), or the path of the
   * config file: absolute, or relative to the project with its extension (`/configs/relizy.config.ts`)
   * @default 'relizy'
   */
  configName?: string
  /**
   * Release profile to apply (`profiles` of the config), as `--profile`: its options
   * come after the config file and before the options of this run
   */
  profile?: string
  /**
   * Called with each event of the run (steps started, done, failed or skipped, progress, links,
   * logs, the end): the same events as `RELIZY_REPORTER=json`, for a program following the run.
   * A listener that throws does not stop the run.
   */
  onProgress?: RelizyEventListener
  /**
   * Validates the bump plan instead of the prompt of the terminal, once the versions are computed and
   * before anything is written: `false` cancels the run as a refused prompt (a `RelizyCancelError`,
   * nothing written). An error thrown by it fails the run (nothing written, the error as is): throw a
   * `RelizyCancelError` to cancel instead. Not called with `yes`, nor with `bump.yes: true` in the
   * config or the profile. For an application asking in its own interface
   */
  onConfirm?: (plan: ConfirmPlan) => boolean | Promise<boolean>
  /**
   * Publish a canary release from the current commit
   * @default false
   */
  canary?: boolean
  /**
   * Override of `monorepo.privatePackages`: `release` bumps the private packages too
   */
  privatePackages?: PrivatePackages
  /**
   * Only process these version groups (`monorepo.groups`), by name.
   * @default all groups
   */
  groups?: string[]
}

export interface ChangelogConfig {
  /**
   * Command formatting the changelogs once written, run from the root: `{{files}}` is
   * replaced by their paths (e.g. `eslint --fix {{files}}`). Without it, the formatter
   * of the root `package.json` (Biome, Prettier, oxfmt, dprint, else ESLint) formats
   * the changelogs written; `false` formats nothing.
   * @default the formatter detected
   */
  formatCmd?: string | false
  /**
   * Generate changelog at root level with all changes
   * @default true
   */
  rootChangelog?: boolean
  /**
   * Include commit body in the changelog.
   * @default true
   */
  includeCommitBody?: boolean
  /**
   * One line per pull request merged with a merge commit, from its title, instead
   * of one per commit: as a squash merge, without squashing. The versions are still
   * computed from all the commits.
   * @default false
   */
  groupByPr?: boolean
}
export interface ChangelogOptions extends ChangelogConfig {
  /**
   * Start tag
   */
  from?: string
  /**
   * End tag
   */
  to?: string
  /**
   * Run without side effects
   * @default false
   */
  dryRun?: boolean
  /**
   * Bump result
   */
  bumpResult?: BumpResultTruthy
  /**
   * Use custom config
   */
  config?: ResolvedRelizyConfig
  /**
   * Set log level
   */
  logLevel?: RelizyLogLevel
  /**
   * Custom config file name (e.g. `relizy.standalone` for `relizy.standalone.config.ts`), or the path of the
   * config file: absolute, or relative to the project with its extension (`/configs/relizy.config.ts`)
   * @default 'relizy'
   */
  configName?: string
  /**
   * Release profile to apply (`profiles` of the config), as `--profile`: its options
   * come after the config file and before the options of this run
   */
  profile?: string
  /**
   * Called with each event of the run (steps started, done, failed or skipped, progress, links,
   * logs, the end): the same events as `RELIZY_REPORTER=json`, for a program following the run.
   * A listener that throws does not stop the run.
   */
  onProgress?: RelizyEventListener
  /**
   * Generate changelog for all packages even if there are no commits
   * @default false
   */
  force: boolean
  /**
   * Custom suffix for prerelease versions - replace the last .X with .suffix (e.g. 1.0.0-beta.0 -> 1.0.0-beta.suffix)
   */
  suffix?: string
  /**
   * Override AI configuration for this run
   * true = force-enable AI, false = force-disable AI, undefined = use config
   */
  ai?: boolean
  /**
   * Check the AI provider before writing, when the AI rewrites the changelogs
   * @default true
   */
  safetyCheck?: boolean
  /**
   * Override of `monorepo.privatePackages`: `release` generates the changelogs of the private packages too
   */
  privatePackages?: PrivatePackages
  /**
   * Only process these version groups (`monorepo.groups`), by name.
   * @default all groups
   */
  groups?: string[]
}

export interface ProviderReleaseOptions {
  /**
   * Start tag
   */
  from?: string
  /**
   * End tag
   */
  to?: string
  /**
   * Git token (GitHub or GitLab)
   */
  token?: string
  /**
   * Use custom config
   */
  config?: ResolvedRelizyConfig
  /**
   * Custom config file name (e.g. `relizy.standalone` for `relizy.standalone.config.ts`), or the path of the
   * config file: absolute, or relative to the project with its extension (`/configs/relizy.config.ts`)
   * @default 'relizy'
   */
  configName?: string
  /**
   * Release profile to apply (`profiles` of the config), as `--profile`: its options
   * come after the config file and before the options of this run
   */
  profile?: string
  /**
   * Called with each event of the run (steps started, done, failed or skipped, progress, links,
   * logs, the end): the same events as `RELIZY_REPORTER=json`, for a program following the run.
   * A listener that throws does not stop the run.
   */
  onProgress?: RelizyEventListener
  /**
   * Git provider
   * @default 'github'
   */
  provider?: GitProvider
  /**
   * Bump result
   */
  bumpResult?: BumpResultTruthy
  /**
   * Set log level
   */
  logLevel?: RelizyLogLevel
  /**
   * Run without side effects
   * @default false
   */
  dryRun?: boolean
  /**
   * Check the token and the provider before creating the releases (`false` skips it, as `--no-safety-check`)
   * @default true
   */
  safetyCheck?: boolean
  /**
   * Generate changelog for all packages even if there are no commits
   * @default false
   */
  force: boolean
  /**
   * Custom suffix for prerelease versions - replace the last .X with .suffix (e.g. 1.0.0-beta.0 -> 1.0.0-beta.suffix)
   */
  suffix?: string
  /**
   * Override AI configuration for this run
   * true = force-enable AI, false = force-disable AI, undefined = use config
   */
  ai?: boolean
  /**
   * Only process these version groups (`monorepo.groups`), by name.
   * @default all groups
   */
  groups?: string[]
}

export interface SocialOptions {
  /**
   * Start tag
   */
  from?: string
  /**
   * End tag
   */
  to?: string
  /**
   * Use custom config
   */
  config?: ResolvedRelizyConfig
  /**
   * Custom config file name (e.g. `relizy.standalone` for `relizy.standalone.config.ts`), or the path of the
   * config file: absolute, or relative to the project with its extension (`/configs/relizy.config.ts`)
   * @default 'relizy'
   */
  configName?: string
  /**
   * Release profile to apply (`profiles` of the config), as `--profile`: its options
   * come after the config file and before the options of this run
   */
  profile?: string
  /**
   * Called with each event of the run (steps started, done, failed or skipped, progress, links,
   * logs, the end): the same events as `RELIZY_REPORTER=json`, for a program following the run.
   * A listener that throws does not stop the run.
   */
  onProgress?: RelizyEventListener
  /**
   * Bump result (contains release information)
   */
  bumpResult?: BumpResultTruthy
  /**
   * Set log level
   */
  logLevel?: RelizyLogLevel
  /**
   * Run without side effects
   * @default false
   */
  dryRun?: boolean
  /**
   * Check the credentials of the enabled platforms before posting (`false` skips it, as `--no-safety-check`)
   * @default true
   */
  safetyCheck?: boolean
  /**
   * Override AI configuration for this run
   * true = force-enable AI, false = force-disable AI, undefined = use config
   */
  ai?: boolean
  /**
   * Override `social.slack.changelog` for this run
   */
  slackFormat?: SocialChangelog
  /**
   * Prerelease suffix, forwarded to package discovery in independent mode
   * when no bump result is available (standalone `social` runs).
   */
  suffix?: string
  /**
   * Force package discovery to include all packages (independent standalone runs).
   * @default false
   */
  force?: boolean
  /**
   * Only process these version groups (`monorepo.groups`), by name.
   * @default all groups
   */
  groups?: string[]
}

export interface PublishConfig {
  /**
   * Extra arguments of the publish command of every package and registry,
   * after the ones of relizy (e.g. `['--provenance']`)
   * @default []
   */
  args?: string[]
  /**
   * Package manager (e.g. `pnpm`, `npm`, `yarn` or `bun`)
   */
  packageManager?: PackageManager
  /**
   * NPM registry URL (e.g. `https://registry.npmjs.org/`). Without it, the
   * registry of the npm config (`.npmrc`), unless `registries` is set: the
   * packages then go only to the declared registries
   */
  registry?: string
  /**
   * NPM tag (e.g. `latest`)
   */
  tag?: string
  /**
   * NPM access level (e.g. `public` or `restricted`)
   */
  access?: 'public' | 'restricted'
  /**
   * NPM OTP (e.g. `123456`)
   */
  otp?: string
  /**
   * Command to build your packages before publishing (e.g. `pnpm build`)
   */
  buildCmd?: string
  /**
   * Check, before publishing, what each registry the packages need will accept: the login or token (`whoami`, npm and pnpm), the npm of trusted publishing (OIDC) and whether npm trusts the job for each package published (warnings only), the npm a staged publish needs, the notes on tokens (direct publishing with granular tokens ends in January 2027)
   * @default true
   */
  safetyCheck?: boolean
  /**
   * Maximum time in milliseconds for the registry authentication safety check
   * before it is aborted. Prevents the release from hanging indefinitely when
   * the registry (or a proxy) never answers.
   * @default 15000
   */
  safetyCheckTimeout?: number
  /**
   * Additional registries to publish to, on top of `registry` (if set).
   * Entries without `packageFilter` apply to every package (mirroring);
   * entries with `packageFilter` only apply to packages matching one of the
   * glob patterns. Without `registry`, only these registries are used: a
   * package that no entry covers goes to the registry of the npm config.
   */
  registries?: RegistryTarget[]
  /**
   * Skip a package (per registry) instead of failing when its version already
   * exists on the registry. Makes re-running a release idempotent: a retried
   * job whose version is already published (e.g. a canary rerun on the same
   * commit, or a partially completed publish) succeeds and only publishes what
   * is missing, rather than crashing on the registry's "cannot overwrite"
   * error. When disabled (the default), that situation still fails, but with a
   * clear error message instead of the raw registry error.
   * @default false
   */
  skipExistingVersions?: boolean
  /**
   * Before publishing, check the internal dependencies declared with the
   * `workspace:` protocol (`workspace:*`, `workspace:^`, `workspace:~`) in
   * `dependencies`, `peerDependencies` and `optionalDependencies`: the version
   * the package manager will write must be published by this run or already be
   * on the registry. Fails when the registry confirms the version is missing
   * (the published package could not be installed), warns when the registry
   * cannot be queried.
   * @default true
   */
  checkWorkspaceDependencies?: boolean
  /**
   * Upload the versions to the npm staging area instead of publishing them: a maintainer approves each one with 2FA before it is installable (`relizy stage approve`, the approval step of `relizy release`, or npmjs.com).
   * - `false`: publish directly.
   * - `true`: stage every version, except canaries.
   * - `{ tags, packages }`: stage the versions that match every filter given. `tags`: dist-tags (`['latest']`: stable releases staged, prereleases direct). `packages`: names or globs (`['@scope/core', '@scope/plugin-*']`).
   *
   * Only npmjs stages: on other registries the versions are published directly. A canary is staged only when `tags` lists its tag, or with `--staged` on its run. A profile with `staged: { tags }` over a config with `staged: { packages }` keeps both filters: set the whole object or a boolean to replace it. Pass `--staged` or `--no-staged` to decide for one run.
   * @default false
   * @see https://relizy.dev/guide/staged-publishing
   */
  staged?: StagedPublishing
  /**
   * What `relizy release` (and `relizy publish` run alone) does with the versions it staged, once pushed. Only used when the run staged something.
   * - `'prompt'`: ask in an interactive terminal (an app answers through `onPrompt`), then one 2FA for all of them.
   * - `true`: approve without asking; npm still asks for the 2FA code.
   * - `false`: never; approve later with `relizy stage approve` or on npmjs.com.
   *
   * Never in CI, whatever the value: npm only accepts an interactive 2FA, never a CI or OIDC token. The release succeeds and lists the versions awaiting approval. Pass `--approve` or `--no-approve` to decide for one run.
   * @default 'prompt'
   */
  approve?: 'prompt' | boolean
}

export interface PublishOptions extends PublishConfig {
  /**
   * Registry token (npm, pnpm and bun, injected via `.npmrc`), instead of
   * `tokens.registry`. Yarn is not supported (it uses `.yarnrc.yml`).
   */
  token?: string
  /**
   * Run without side effects
   * @default false
   */
  dryRun?: boolean
  /**
   * Use custom config
   */
  config?: ResolvedRelizyConfig
  /**
   * Bump result
   */
  bumpResult?: BumpResultTruthy
  /**
   * Set log level
   */
  logLevel?: RelizyLogLevel
  /**
   * Custom config file name (e.g. `relizy.standalone` for `relizy.standalone.config.ts`), or the path of the
   * config file: absolute, or relative to the project with its extension (`/configs/relizy.config.ts`)
   * @default 'relizy'
   */
  configName?: string
  /**
   * Release profile to apply (`profiles` of the config), as `--profile`: its options
   * come after the config file and before the options of this run
   */
  profile?: string
  /**
   * Called with each event of the run (steps started, done, failed or skipped, progress, links,
   * logs, the end): the same events as `RELIZY_REPORTER=json`, for a program following the run.
   * A listener that throws does not stop the run.
   */
  onProgress?: RelizyEventListener
  /**
   * Gives the one-time password the registry asks for, instead of the prompt of the terminal:
   * asked once per registry, then reused for the next packages. An empty password (or none) cancels
   * the publish (a `RelizyCancelError`; the packages published before stay published), an error thrown
   * by it fails the publish. For an application asking in its own interface. Also asked for the approval
   * of the staged versions (`purpose: 'approve'`, once for the batch, only when npm needs a code it cannot get on the web)
   */
  onOtp?: (request: OtpRequest) => string | Promise<string>
  /**
   * Answers the questions of the staged versions instead of the prompt of the terminal: approve them now
   * (`approve-staged`, with `publish.approve: 'prompt'`). Without it and without terminal, nothing is approved
   */
  onPrompt?: (request: AppPrompt) => boolean | Promise<boolean>
  /**
   * Shows the web 2FA page of npm to the person (security key, passkey, or a code typed on the page), for
   * the publish and the approval: the run goes on once validated. Checking "skip 2FA for the next 5 minutes"
   * on the page, when npm offers it, covers the whole batch. Without it, the CLI opens the page in the browser
   */
  onWebAuth?: WebAuthHandler
  /**
   * Custom suffix for prerelease versions - replace the last .X with .suffix (e.g. 1.0.0-beta.0 -> 1.0.0-beta.suffix)
   */
  suffix?: string
  /**
   * Bump even if there are no commits
   * @default false
   */
  force?: boolean
  /**
   * Only process these version groups (`monorepo.groups`), by name.
   * @default all groups
   */
  groups?: string[]
}

export interface ReleaseReportConfig {
  /**
   * In GitHub Actions, write the outputs of the step (`released`, `status`,
   * `version`, `tags`, `packages`, `branch`, `commit`, `dist_tags`, `urls`,
   * `install`, `failed_steps`, `report`, `summary`) and the summary of the run
   * @default true
   */
  github?: boolean
  /**
   * File to write the report to, as JSON (relative to `cwd`)
   */
  json?: string
  /**
   * File to write the outputs to, as dotenv (`RELIZY_RELEASED=true`...),
   * for the `artifacts:reports:dotenv` of GitLab CI (relative to `cwd`)
   */
  dotenv?: string
  /**
   * File to write the summary of the release to, as markdown (the summary of
   * a GitHub Actions run), e.g. for an artifact of GitLab CI (relative to `cwd`)
   */
  markdown?: string
  /**
   * Set the commit status `relizy/release` on the commit being released and update it while it runs (at each step on GitHub, the first step and the end on GitLab), so that the forge, a program or a teammate follows a CI release while it runs: the log of a CI job is not readable by a program while it runs. Needs `statuses: write` on GitHub, a token with the `api` scope on GitLab (the job token cannot set statuses). Only in GitHub Actions and GitLab CI, never in dry-run nor on a pull request run. It never fails a release: `true` warns once when it cannot be set, `'auto'` says nothing (the default of the GitHub action). Given as a flag or an option of `release()`, `'auto'` keeps the value of the config file.
   * @default false
   */
  status?: boolean | 'auto'
}

/**
 * A release note: the text of one product, whatever its packages and their version groups
 */
export interface ReleaseNote {
  /**
   * Identifier of the note, unique: in its path (`{{name}}`), the logs and `--note`
   */
  name: string
  /**
   * The packages the note tells about, by name or glob (`*` for every package, the scoped ones
   * included). A note can gather packages of several version groups, a package can be in several notes.
   */
  packages: string[]
  /**
   * Name of the package whose version is the one of the note, one of `packages`. The note is only
   * written when this package is released, with every change of `packages` since its previous release.
   * Without it, the version is the one the released packages share, else the note is dated.
   */
  version?: string
  /**
   * Path of the file, instead of `releaseNotes.output`
   */
  output?: string
  /**
   * Title of the note, instead of `releaseNotes.title`
   */
  title?: string
  /**
   * The GitHub or GitLab release of the version takes the text of the note instead of the changelog:
   * the release of the root for a `unified` or `selective` package, the one of the package that gives
   * its version for an `independent` one
   * @default false
   */
  providerRelease?: boolean
}

/**
 * Release notes for the users of a product, next to the changelogs: one entry per pull request, without
 * the internal details
 */
export interface ReleaseNotesConfig {
  /**
   * The notes to write
   * @default one note with every package
   */
  notes?: ReleaseNote[]
  /**
   * Path of the files, relative to the root: `{{version}}` (required) and `{{name}}` are replaced
   * @default 'release-notes/{{version}}.md', or 'release-notes/{{name}}/{{version}}.md' with several notes
   */
  output?: string
  /**
   * Title of the notes: `{{version}}`, `{{date}}` and `{{name}}` are replaced. A note without version has its date only.
   * @default '{{version}} - {{date}}'
   */
  title?: string
  /**
   * Write `version`, `date` and `name` in a YAML frontmatter instead of the title, for a static site
   * @default false
   */
  frontmatter?: boolean
  /**
   * The commit types kept, in this order. An object also gives the title of their section
   * (`{ feat: 'New' }`), the one of `types` otherwise. A breaking change is always kept.
   * @default ['feat', 'fix', 'perf']
   */
  types?: string[] | Record<string, string>
  /**
   * The types whose entries keep their details, the others have one line. A breaking change always keeps them.
   * @default ['feat']
   */
  details?: string[]
  /**
   * Show the scope before each entry
   * @default false
   */
  scopes?: boolean
  /**
   * Show the numbers and links of the pull requests and the hashes, and keep the links to the repository
   * @default false
   */
  references?: boolean
  /**
   * List the dependency updates (scope `deps`) in a last section, even the ones of a type turned off
   * (`chore: false`). They are left out otherwise, except the breaking ones.
   * @default false
   */
  dependencies?: boolean
  /**
   * Also write a note for each prerelease
   * @default true
   */
  prereleases?: boolean
  /**
   * Terms that must never be in a note: a string is a whole word, whatever its case, a regular
   * expression is used as is. The release stops before anything is published when one is found.
   * @default []
   */
  forbidden?: (string | RegExp)[]
}

/**
 * Options of `releaseNotes()`, the ones of `relizy release-notes`
 */
export interface ReleaseNotesOptions {
  /**
   * Start of the changes, for every note
   * @default the previous release
   */
  from?: string
  /**
   * End of the changes: the version and the date of the notes are the ones of this ref
   * @default the current versions
   */
  to?: string
  /**
   * Only these notes, by name
   */
  notes?: string[]
  /**
   * Replace the file of a version already written, kept otherwise
   * @default false
   */
  overwrite?: boolean
  /**
   * Command formatting the notes once written, instead of `changelog.formatCmd`; `false` not to format them
   */
  formatCmd?: string | false
  /**
   * Turn the AI on or off, instead of `ai.releaseNotes.enabled`
   */
  ai?: boolean
  /**
   * Run without side effects
   * @default false
   */
  dryRun?: boolean
  /**
   * Set log level
   */
  logLevel?: RelizyLogLevel
  /**
   * Config already loaded
   */
  config?: ResolvedRelizyConfig
  /**
   * Name or path of the config file
   */
  configName?: string
  /**
   * Profile of the config to apply
   */
  profile?: string
  /**
   * Result of the bump, in a release
   */
  bumpResult?: BumpResultTruthy
  /**
   * Only the packages of these version groups count as released
   */
  groups?: string[]
  /**
   * What to do with the private packages, instead of `monorepo.privatePackages`
   */
  privatePackages?: PrivatePackages
  /**
   * Check the AI provider before writing
   * @default true
   */
  safetyCheck?: boolean
  /**
   * Called with each event of the command
   */
  onProgress?: RelizyEventListener
}

export interface ReleaseConfig {
  /**
   * Publish a canary release from the current commit, as `--canary`: a prerelease
   * version (`bump.preid`, `canary` by default) with the short sha of the commit,
   * published under the `canary` npm tag (`publish.tag`), without commit, tag,
   * push, changelog, provider release nor social post.
   * @default false
   */
  canary?: boolean
  /**
   * Commit changes and create tag
   * @default true
   */
  commit?: boolean
  /**
   * Push changes to your repository (commit and tag(s))
   * @default true
   */
  push?: boolean
  /**
   * Generate changelog files (CHANGELOG.md)
   * @default true
   */
  changelog?: boolean
  /**
   * Write the release notes, when `releaseNotes` is set
   * @default true
   */
  releaseNotes?: boolean
  /**
   * Publish release to your repository (github or gitlab)
   * @default true
   */
  providerRelease?: boolean
  /**
   * Publish release to your registry
   * @default true
   */
  publish?: boolean
  /**
   * Skip git verification while committing by using --no-verify flag
   * @default false
   */
  noVerify?: boolean
  /**
   * Check that the working directory is clean before the release (with
   * `bump.clean`), a confirmation is asked otherwise
   * @default true
   */
  clean?: boolean
  /**
   * Create tag
   * @default true
   */
  gitTag?: boolean
  /**
   * Post release announcements to social media platforms (the platforms
   * enabled in `social`)
   * @default true
   */
  social?: boolean
  /**
   * Post a comment with the outcome of the release on the pull request
   * @default true
   */
  prComment?: boolean
  /**
   * Merge the released branch into the branches of the rules of `sync` that
   * match it, once the release commit is pushed (nothing when no rule matches). A conflict or a refused
   * push does not fail the release: the step fails and says how to merge by hand
   * @default true
   */
  sync?: boolean
  /**
   * Report of the release, to run something only when a release happens:
   * the outputs and the summary of GitHub Actions, a JSON file, a dotenv file
   * (GitLab CI). Written in dry-run too, where `released` is `false`.
   * @default { github: true }
   */
  report?: ReleaseReportConfig
}

export interface ReleaseOptions extends ReleaseConfig, BumpConfig, ChangelogConfig, PublishConfig {
  /**
   * Run without side effects
   * @default false
   */
  dryRun?: boolean
  /**
   */
  from?: string
  /**
   */
  to?: string
  /**
   */
  token?: string
  /**
   */
  logLevel?: RelizyLogLevel
  /**
   * @default 'relizy'
   */
  configName?: string
  /**
   * Release profile to apply (`profiles` of the config), as `--profile`: its options
   * come after the config file and before the options of this run
   */
  profile?: string
  /**
   * Called with each event of the run (steps started, done, failed or skipped, progress, links,
   * logs, the end): the same events as `RELIZY_REPORTER=json`, for a program following the run.
   * A listener that throws does not stop the run.
   */
  onProgress?: RelizyEventListener
  /**
   * Validates the bump plan instead of the prompt of the terminal, once the versions are computed and
   * before anything is written: `false` cancels the run as a refused prompt (a `RelizyCancelError`,
   * nothing written). An error thrown by it fails the run (nothing written, the error as is): throw a
   * `RelizyCancelError` to cancel instead. Not called with `yes`, nor with `bump.yes: true` in the
   * config or the profile. For an application asking in its own interface
   */
  onConfirm?: (plan: ConfirmPlan) => boolean | Promise<boolean>
  /**
   * Gives the one-time password the registry asks for, instead of the prompt of the terminal:
   * asked once per registry, then reused for the next packages. An empty password (or none) cancels
   * the publish (a `RelizyCancelError`; the packages published before stay published), an error thrown
   * by it fails the publish. For an application asking in its own interface. Also asked for the approval
   * of the staged versions (`purpose: 'approve'`, once for the batch, only when npm needs a code it cannot get on the web)
   */
  onOtp?: (request: OtpRequest) => string | Promise<string>
  /**
   * Answers the questions of the staged versions instead of the prompt of the terminal: approve them now
   * (`approve-staged`, with `publish.approve: 'prompt'`). Without it and without terminal, nothing is approved
   */
  onPrompt?: (request: AppPrompt) => boolean | Promise<boolean>
  /**
   * Shows the web 2FA page of npm to the person (security key, passkey, or a code typed on the page), for
   * the publish and the approval: the run goes on once validated. Checking "skip 2FA for the next 5 minutes"
   * on the page, when npm offers it, covers the whole batch. Without it, the CLI opens the page in the browser
   */
  onWebAuth?: WebAuthHandler
  /**
   * Config already resolved by `loadRelizyConfig()`: used as is instead of loading the config file
   * (the profile, the `overrides` and the options of the call still apply over it)
   */
  config?: ResolvedRelizyConfig
  /**
   * Options applied over the config file (or over `config`), under the options of the call:
   * a local overlay without writing a file. The hooks of the overlay run after those of the config.
   */
  overrides?: RelizyConfigOverrides
  /**
   * Bump even if there are no commits
   * @default false
   */
  force?: boolean
  /**
   * Custom suffix for prerelease versions - replace the last .X with .suffix (e.g. 1.0.0-beta.0 -> 1.0.0-beta.suffix)
   */
  suffix?: string
  /**
   * Git provider (e.g. `github` or `gitlab`)
   * @default 'github'
   */
  provider?: GitProvider
  /**
   * Run the safety checks before writing anything: tokens, registry access, branch up to date (`false` skips them, as `--no-safety-check`)
   * @default true
   */
  safetyCheck?: boolean
  /**
   * NPM token (e.g. "123456")
   */
  publishToken?: string
  /**
   * Override PR/MR number for PR comment features
   */
  prNumber?: number
  /**
   * Override of `monorepo.privatePackages`: `release` releases the private packages too
   */
  privatePackages?: PrivatePackages
  /**
   * Override AI configuration for this run
   * true = force-enable AI, false = force-disable AI, undefined = use config
   */
  ai?: boolean
  /**
   * Override `social.slack.changelog` for this run
   */
  slackFormat?: SocialChangelog
  /**
   * Only process these version groups (`monorepo.groups`), by name.
   * @default all groups
   */
  groups?: string[]
  /**
   * The branches the released branch is merged into for this run, instead of the rules of `sync`
   */
  syncBranches?: string[]
  /**
   * Override of `sync.mode` and of the modes of its rules for this run
   */
  syncMode?: SyncMode
  /**
   * Override of `prComment.mode` for this run
   */
  prCommentMode?: PrCommentMode
}

export interface TwitterCredentials {
  /**
   * Twitter API Key (Consumer Key)
   */
  apiKey?: string
  /**
   * Twitter API Secret (Consumer Secret)
   */
  apiKeySecret?: string
  /**
   * Twitter Access Token
   */
  accessToken?: string
  /**
   * Twitter Access Token Secret
   */
  accessTokenSecret?: string
}

export interface TwitterSocialConfig {
  /**
   * Enable Twitter posting
   * @default false
   */
  enabled?: boolean
  /**
   * Skip Twitter posting for prerelease versions (alpha, beta, rc, etc.)
   * Only stable versions will be posted to Twitter
   * @default true
   */
  onlyStable?: boolean
  /**
   * Custom message template
   * Available variables: {{releaseTitle}}, {{projectName}}, {{newVersion}}, {{packageList}}, {{packageCount}}, {{changelog}}, {{releaseUrl}}, {{changelogUrl}} (see `SocialTemplateVariables`)
   * @default '📣 {{releaseTitle}}\n\n{{changelog}}\n\n{{releaseUrl}}\n{{changelogUrl}}'
   */
  template?: string
  /**
   * Twitter credentials (optional - falls back to environment variables)
   */
  credentials?: TwitterCredentials
  /**
   * Maximum length of the tweet
   * @default 280
   */
  postMaxLength?: number
  /**
   * Versions never announced in the tweet
   */
  exclude?: SocialExclude
}

export interface SlackCredentials {
  /**
   * Slack Bot Token or User OAuth Token (starts with `xoxb-`).
   * Required scopes: chat:write (and chat:write.public for public channels without bot invite).
   * Env fallback: SLACK_TOKEN, RELIZY_SLACK_TOKEN.
   * Ignored when social.slack.webhookUrl is set (webhook takes priority).
   */
  token?: string
}

/**
 * The changelog of a post:
 * - `full`: the commit bodies and the PR/issue links included.
 * - `summary`: the commit titles only.
 * - `none` (or `false`): no changelog, the links of the post lead to it.
 */
export type SocialChangelog = 'full' | 'summary' | 'none' | false

/**
 * How the Slack message renders its changelog: `summary` in mrkdwn sections,
 * `full` as rich text blocks
 */
export type SlackChangelogFormat = 'summary' | 'full'

export interface SlackSocialConfig {
  /**
   * Enable Slack posting
   * @default false
   */
  enabled?: boolean
  /**
   * Skip Slack posting for prerelease versions (alpha, beta, rc, etc.)
   * Only stable versions will be posted to Slack
   * @default true
   */
  onlyStable?: boolean
  /**
   * Slack channel ID or name (e.g., "#releases" or "C1234567890").
   * Required when using token-based authentication.
   * Ignored (with warning) when webhookUrl is set - the channel is baked into the webhook URL.
   */
  channel?: string
  /**
   * Slack Incoming Webhook URL. When set, takes priority over token-based auth.
   * Env fallback: SLACK_WEBHOOK_URL, RELIZY_SLACK_WEBHOOK_URL.
   * See: https://api.slack.com/messaging/webhooks
   */
  webhookUrl?: string
  /**
   * Custom message template
   * Available variables: {{releaseTitle}}, {{projectName}}, {{newVersion}}, {{packageList}}, {{packageCount}}, {{changelog}}, {{releaseUrl}}, {{changelogUrl}}, {{contributors}}, {{packages}} (see `SocialTemplateVariables`)
   */
  template?: string
  /**
   * Slack credentials (optional - falls back to environment variables)
   */
  credentials?: SlackCredentials
  /**
   * The changelog of the Slack message.
   * - `full`: commit bodies and PR/issue links included, rendered as rich text blocks
   *   (one per changelog section). Commit bodies follow `changelog.includeCommitBody`.
   * - `summary`: commit titles only, in a single section capped at `postMaxLength`.
   * - `none` (or `false`): no changelog.
   * Can be overridden with the `--slack-format` CLI flag.
   * @default 'summary'
   */
  changelog?: SocialChangelog
  /**
   * Maximum length (in characters) of the changelog rendered inside the Slack message.
   * When exceeded, `summary` drops the last commits, `full` cuts the changelog where the limit
   * is reached (even inside a commit body) with an ellipsis; the commits left out entirely are
   * announced with an "… and N more changes" line.
   * Defaults to 2500 in `summary` format (Slack's section limit is 3000) and to no limit
   * in `full` format, where the message is only bounded by Slack's 50 blocks.
   */
  postMaxLength?: number
  /**
   * Hide the contributors block in Slack messages.
   * If config.noAuthors is true globally, contributors are always hidden regardless of this setting.
   * @default false
   */
  noAuthors?: boolean
  /**
   * Hide the packages block (list of bumped packages with their before → after versions).
   * @default false
   */
  noPackages?: boolean
  /**
   * The versions to announce and their content (title, message, links).
   * Without it, every version is announced; with it, only the versions
   * matching an entry.
   */
  announcements?: SocialAnnouncement[]
  /**
   * Versions never announced, even when an announcement matches them
   */
  exclude?: SocialExclude
}

/**
 * A link of an announcement: a button of a Teams card, a link of a Slack
 * section. The `title` and the `url` accept the variables of the announcement
 * (see `SocialAnnouncementVariables`), e.g.
 * `{ title: '🎨 Storybook', url: 'https://{{shortName}}.example.com' }`.
 * A link whose URL is empty is left out.
 */
export interface SocialLink {
  title: string
  url: string
}

/**
 * The content of the announcement of a version. The texts accept the
 * variables of the announcement (see `SocialAnnouncementVariables`).
 */
export interface SocialAnnouncementContent {
  /**
   * Title of the version: of its Teams card (or section), of its Slack section
   * (or header, when the message announces a single version)
   */
  title?: string
  /**
   * Text under the title, in markdown (bold, italic, links, lists)
   */
  message?: string
  /**
   * URL of the changelog link of the version; `false` removes the link
   */
  changelogUrl?: string | false
  /**
   * Links added after the release notes and the changelog
   */
  links?: SocialLink[]
}

/**
 * An announcement of `social.teams.announcements` or
 * `social.slack.announcements`: the content of the versions of a version
 * group, or of the packages matching a glob.
 * - `{ group }`: the root version of a `unified`/`selective` group, each
 *   package of an `independent` group.
 * - `{ package }`: the packages of an `independent` group (or without
 *   version groups) whose name matches the glob (`@scope/*`); the version of
 *   a project without monorepo is announced under its name. Its fields
 *   override the ones of its group entry.
 */
export type SocialAnnouncement = SocialAnnouncementContent & ({ group: string, package?: never } | { package: string, group?: never })

/**
 * Versions never announced by a platform
 */
export interface SocialExclude {
  /**
   * Names of the version groups (`monorepo.groups`)
   */
  groups?: string[]
  /**
   * Package names or globs (`@scope/internal-*`), matched against the
   * packages of the `independent` groups and the name of the project
   */
  packages?: string[]
}

/**
 * Variables of the texts and links of an announcement
 */
export interface SocialAnnouncementVariables {
  /**
   * The package name, the project name (the title of the group with version
   * groups) for a `unified`/`selective` version
   */
  name: string
  /**
   * `name` without its scope (`@scope/ui` gives `ui`)
   */
  shortName: string
  newVersion: string
  tag: string
  projectName: string
  /**
   * Title of the version group, empty without version groups
   */
  groupTitle: string
  /**
   * GitHub/GitLab release of the version
   */
  releaseUrl: string
  /**
   * Changelog of the version
   */
  changelogUrl: string
}

/**
 * - `version`: one card per version released (the root version, each package
 *   of an `independent` group).
 * - `release`: one card for the release, with a section per version.
 */
export type TeamsCardsMode = 'version' | 'release'

export interface TeamsSocialConfig extends SocialAnnouncementContent {
  /**
   * Enable the Teams cards
   * @default false
   */
  enabled?: boolean
  /**
   * Skip the prerelease versions (alpha, beta, rc, etc.)
   * @default true
   */
  onlyStable?: boolean
  /**
   * URL of the Teams workflow ("When a Teams webhook request is received"
   * trigger). It holds a secret (`sig`): prefer the environment.
   * Env fallback: RELIZY_TEAMS_WEBHOOK_URL, TEAMS_WEBHOOK_URL, or the URL in
   * base64 in RELIZY_TEAMS_WEBHOOK_URL_B64, TEAMS_WEBHOOK_URL_B64 (a masked
   * GitLab variable refuses the characters of the URL).
   */
  webhookUrl?: string
  /**
   * One card per version, or one card for the release
   * @default 'version'
   */
  cards?: TeamsCardsMode
  /**
   * The changelog in the card: `full` (the commit bodies included), `summary`
   * (the commit titles, rewritten with `ai.social.teams`), or `none` (or
   * `false`), the buttons linking to it. Cut between two changes to fit in the
   * 28 KB of a card.
   * @default 'none'
   */
  changelog?: SocialChangelog
  /**
   * Text of the badge above the title; `false` removes it
   * @default 'New release' ('Prerelease' for a prerelease)
   */
  badge?: string | false
  /**
   * Locale of the date of the card (BCP 47, e.g. `fr-FR`)
   * @default 'en-US'
   */
  locale?: string
  /**
   * The versions to announce and their content. Without it, every version is
   * announced with the content of `social.teams`; with it, only the versions
   * matching an entry.
   */
  announcements?: SocialAnnouncement[]
  /**
   * Versions never announced, even when an announcement matches them
   */
  exclude?: SocialExclude
}

export type AIProviderName = 'claude-code' | 'ai-sdk'

export interface ClaudeCodeProviderOptions {
  /**
   * Anthropic API key.
   * Fallback env: `RELIZY_ANTHROPIC_API_KEY`, `ANTHROPIC_API_KEY`.
   */
  apiKey?: string
  /**
   * Claude Code OAuth token.
   * Fallback env: `RELIZY_CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`.
   */
  oauthToken?: string
  /**
   * Model id or alias (e.g. `haiku`, `sonnet`, `opus`, or a versioned id).
   * @default 'haiku'
   */
  model?: string
}

export interface AiSdkProviderOptions {
  /**
   * Language model: an instance from a provider package (e.g. `openai('gpt-5-mini')`
   * from `@ai-sdk/openai`), or a model id of the Vercel AI Gateway (e.g. `'openai/gpt-5-mini'`).
   * @see https://ai-sdk.dev/providers/ai-sdk-providers
   */
  model: LanguageModel
  /**
   * Reasoning effort, for the models that support it.
   * Not sent when unset: the default of the provider applies.
   */
  reasoning?: CallSettings['reasoning']
}

export type AIPromptTarget = 'changelog' | 'providerRelease' | 'releaseNotes' | 'twitter' | 'slack' | 'teams'
export type AISystemPromptOverrides = Partial<Record<AIPromptTarget, string>>

export interface AIExtraGuidelines extends Partial<Record<AIPromptTarget, string>> {
  /**
   * Directives appended to every target, before the target-specific ones
   */
  global?: string
}

export interface AITargetConfig {
  /**
   * Enable AI for this target
   * @default false
   */
  enabled?: boolean
  /**
   * Rewrite only the stable versions: a prerelease keeps its raw changelog,
   * without an AI call. Overrides `ai.onlyStable` for this target.
   * @default ai.onlyStable
   */
  onlyStable?: boolean
}

export interface AIChangelogConfig extends AITargetConfig {
  /**
   * Rewrite the root `CHANGELOG.md` of a monorepo. The one of an `independent` release gathers the
   * changelogs of its packages: each of its sections is then rewritten, even the one of a package left
   * out of `packages`. No effect on a single package.
   * @default true
   */
  root?: boolean
  /**
   * Rewrite the `CHANGELOG.md` of the packages: all of them (`true`), none (`false`), or the ones whose
   * name is in the list (names or globs, `*` for every package). No effect on a single package.
   * @default true
   * @example ['maz-ui', '@maz-ui/*']
   */
  packages?: boolean | string[]
}

export interface AIDiffOptions {
  /**
   * Globs of the files left out, relative to the root of the repository, added to the default ones
   * @example ['src/generated/**']
   */
  exclude?: string[]
  /**
   * Maximum size sent by call, in bytes. `claude-code` accepts about 120000, changelog included.
   * @default 100000
   */
  maxSize?: number
}

export interface AISocialConfig {
  /**
   * Twitter-specific AI activation
   */
  twitter?: AITargetConfig
  /**
   * Slack-specific AI activation
   */
  slack?: AITargetConfig
  /**
   * Teams-specific AI activation (with `social.teams.changelog: 'summary'`)
   */
  teams?: AITargetConfig
}

export interface AIConfig {
  /**
   * AI provider name
   * @default 'claude-code'
   */
  provider?: AIProviderName
  /**
   * Provider-specific options, keyed by provider name.
   */
  providers?: {
    'claude-code'?: ClaudeCodeProviderOptions
    'ai-sdk'?: AiSdkProviderOptions
  }
  /**
   * Output language (ISO 639-1 code or plain English name).
   * @default 'en'
   */
  language?: string
  /**
   * Behavior when the provider call fails.
   * - `raw`: fall back to the unmodified changelog body.
   * - `fail`: re-throw the error.
   * @default 'raw'
   */
  fallback?: 'raw' | 'fail'
  /**
   * Extra directives appended to the built-in system prompts.
   * A string applies to every target; an object adds directives per target,
   * appended after the `global` ones.
   * @example 'Always use emojis in the changelog'
   * @example { global: 'Keep package names in English.', slack: 'Mention the owning team.' }
   */
  extraGuidelines?: string | AIExtraGuidelines
  /**
   * Full replacement of the built-in system prompts.
   * When set, the extraGuidelines and base prompts are ignored for that target.
   */
  systemPromptOverrides?: AISystemPromptOverrides
  /**
   * Rewrite only the stable versions: the prereleases (beta, canary...) keep
   * their raw changelog, without an AI call. The `onlyStable` of a target overrides it.
   * @default true
   */
  onlyStable?: boolean
  /**
   * Send the code of the changes to the AI, next to the changelog: the diff of each
   * commit, or of each pull request with `changelog.groupByPr`. Your source code is
   * sent to the AI provider. Lockfiles, snapshots, built and generated files, env
   * files, keys and certificates are left out.
   * @default false
   */
  includeDiff?: boolean | AIDiffOptions
  /**
   * Send the description of the pull requests to the AI, when they have one: it only
   * explains why, the commits and the diff win over it. Needs `changelog.groupByPr`,
   * and a GitHub or GitLab token.
   * @default false
   */
  includePrDescription?: boolean
  /**
   * Enable AI rewriting for the `CHANGELOG.md` files. In a release, the notes of
   * the GitHub/GitLab releases with the same changes reuse the same text.
   * `--ai` of `relizy release` does not turn it on. `root` and `packages` choose the
   * changelogs rewritten, all of them by default.
   */
  changelog?: AIChangelogConfig
  /**
   * Enable AI rewriting for GitHub/GitLab release notes.
   */
  providerRelease?: AITargetConfig
  /**
   * Let the AI write the entries of the release notes (`releaseNotes`), for the users
   * of the product: one call per note, whatever `changelog` says. `--ai` of
   * `relizy release` does not turn it on.
   */
  releaseNotes?: AITargetConfig
  /**
   * Enable AI rewriting for social media posts.
   */
  social?: AISocialConfig
}

export interface SocialConfig {
  /**
   * Twitter configuration
   */
  twitter?: TwitterSocialConfig
  /**
   * Slack configuration
   */
  slack?: SlackSocialConfig
  /**
   * Microsoft Teams configuration
   */
  teams?: TeamsSocialConfig
  /**
   * URL to full changelog (e.g., https://example.com/changelog)
   * This URL will be included in social media posts to allow users to view the complete changelog
   */
  changelogUrl?: string
  // Future social platforms can be added here:
  // linkedin?: LinkedInSocialConfig
  // discord?: DiscordSocialConfig
}

/**
 * Variables of the social templates (`templates.twitterMessage`, `templates.slackMessage`)
 */
export interface SocialTemplateVariables {
  /**
   * `projectName` of the config, else the name of the root `package.json`
   */
  projectName: string
  /**
   * `<name> <version> is out!` when a single version line is released (the
   * root version, or a single package of an `independent` group),
   * `New releases of <projectName>` otherwise
   */
  releaseTitle: string
  /**
   * The version released, empty when several version lines are released
   */
  newVersion: string
  /**
   * Comma-separated `name@version` of the released packages
   */
  packageList: string
  /**
   * Number of released packages
   */
  packageCount: string
  /**
   * Release URL (GitHub/GitLab) of the release, or of its only version line
   */
  releaseUrl?: string
  /**
   * Full changelog URL (`social.changelogUrl`)
   */
  changelogUrl?: string
}

/**
 * A section of a tweet announcing several versions: a `unified`/`selective`
 * group (its version line and highlights), or an `independent` group (its
 * packages, each with its highlights).
 */
export interface TweetSection {
  /**
   * `<title> <version>` of a `unified`/`selective` group, the title of an
   * `independent` group (none without version groups)
   */
  title?: string
  /**
   * Highlights of a `unified`/`selective` group, one bullet each
   */
  highlights?: string[]
  /**
   * Packages of an `independent` group: `<name> <version>`, followed by its first highlight
   */
  packages?: { label: string, highlights: string[] }[]
}

export interface TwitterOptions {
  /**
   * Variables of the template
   */
  variables: SocialTemplateVariables
  /**
   * Changelog of a single version (markdown), or the sections of a release of several versions
   */
  changelog: string | TweetSection[]
  /**
   * Twitter credentials (all fields required)
   */
  credentials: {
    apiKey: string
    apiKeySecret: string
    accessToken: string
    accessTokenSecret: string
  }
  /**
   * Custom Twitter message template
   */
  template: string
  /**
   * Run without side effects
   * @default false
   */
  dryRun?: boolean
  /**
   * Maximum length of the tweet
   * @default 280
   */
  postMaxLength: number
}

/**
 * A section of a Slack message announcing several versions: a
 * `unified`/`selective` group (its changelog), or an `independent` group (its
 * packages, each with its changelog).
 */
export interface SlackReleaseSection {
  /**
   * `<title> <version>` of a `unified`/`selective` group, the title of an
   * `independent` group (none without version groups)
   */
  title?: string
  /**
   * Message of the announcement of a `unified`/`selective` group (markdown),
   * shown under its title
   */
  message?: string
  /**
   * Links of the announcement of a `unified`/`selective` group, shown under its message
   */
  links?: SocialLink[]
  /**
   * Changelog of a `unified`/`selective` group (markdown)
   */
  changelog?: string
  /**
   * Packages of an `independent` group, with their changelog (markdown), and
   * the title (replacing the package name), message and links of their announcement
   */
  packages?: { name: string, title?: string, oldVersion?: string, newVersion: string, message?: string, links?: SocialLink[], changelog: string }[]
}

export interface SlackOptions {
  /**
   * Variables of the template, and of the header of the rich blocks format
   */
  variables: SocialTemplateVariables
  /**
   * Changelog of a single version (markdown), or the sections of a release of several versions
   */
  changelog: string | SlackReleaseSection[]
  /**
   * Slack channel ID or name. Required when using token-based auth.
   */
  channel?: string
  /**
   * Slack Bot Token. Ignored if webhookUrl is set.
   */
  token?: string
  /**
   * Slack Incoming Webhook URL. Takes priority over token.
   */
  webhookUrl?: string
  /**
   * Custom message template
   */
  template?: string
  /**
   * Maximum chars of the changelog rendered in the message.
   * Defaults to 2500 in `summary` format and to no limit in `full` format.
   */
  postMaxLength?: number
  /**
   * Changelog rendering of the message
   * @default 'summary'
   */
  changelogFormat?: SlackChangelogFormat
  /**
   * Contributor names (plain strings, no email/handle). Empty array or undefined → no contributors block.
   */
  contributors?: string[]
  /**
   * Packages bumped in this release. Empty array or undefined → no packages block.
   */
  packages?: SlackPackageEntry[]
  /**
   * Announcement of a single version (`social.slack.announcements`): its
   * message, shown before the changelog, and its links, replacing the buttons
   * of the rich blocks format
   */
  announcement?: { message?: string, links: SocialLink[] }
  /**
   * Credit of the last line of the message, not added to a `template`
   */
  credit?: boolean | Credit
  /**
   * Run without side effects
   * @default false
   */
  dryRun?: boolean
}

/**
 * A bumped-package entry in a Slack message (derived from PackageBumpEntry in src/core/packages.ts).
 * Duplicated here to avoid a core→types back-import; kept in sync by design.
 */
export interface SlackPackageEntry {
  name: string
  oldVersion?: string
  newVersion?: string
  version: string
  hasTransition: boolean
}

/** The tool credited in what relizy publishes (`credit`) */
export interface Credit {
  /** Its name */
  name: string
  /** The http(s) URL of its site, linked by the name */
  url: string
  /** The http(s) URL of its logo, shown before the name; none by default */
  logo?: string
}

export interface TemplatesConfig {
  /**
   * Commit message template (title).
   *
   * Default in `unified`/`selective` modes: `'chore(release): bump version to {{newVersion}}'`.
   * Default in `independent` mode (when not customized): `'chore(release): bump {{packageCount}} packages'`.
   *
   * Available variables:
   * - `{{newVersion}}` - in `independent` mode, comma-separated list of bumped `name@version`; otherwise the new version.
   * - `{{packageCount}}` - number of bumped packages.
   * - `{{packageNames}}` - comma-separated list of bumped package names.
   * - `{{packageList}}` - comma-separated list of bumped `name@version`.
   * - `{{rootVersion}}` - version from the root `package.json`.
   */
  commitMessage?: string
  /**
   * Commit message body template. When defined, it is passed as the commit body.
   *
   * Default in `unified`/`selective` modes: `undefined` (no body).
   * Default in `independent` mode (when `commitMessage` and `commitBody` are not customized): `'{{packageList}}'`.
   *
   * Same variables as `commitMessage`.
   */
  commitBody?: string
  /**
   * Message of the annotated tags. Available variables: {{newVersion}}
   * @default 'Bump version to {{newVersion}}'
   */
  tagMessage?: string
  /**
   * Name of the repository tag (`unified` and `selective` modes, standalone
   * projects), also used to find the previous release. The packages of an
   * `independent` mode are tagged `<name>@<version>`. Available variables: {{newVersion}}
   * @default 'v{{newVersion}}'
   */
  tagBody?: string
  /**
   * Empty changelog content
   * @default 'No relevant changes for this release'
   */
  emptyChangelogContent?: string
  /**
   * Twitter message template
   * Available variables: {{releaseTitle}}, {{projectName}}, {{newVersion}}, {{packageList}}, {{packageCount}}, {{changelog}}, {{releaseUrl}}, {{changelogUrl}} (see `SocialTemplateVariables`)
   * @default '📣 {{releaseTitle}}\n\n{{changelog}}\n\n{{releaseUrl}}\n{{changelogUrl}}'
   */
  twitterMessage?: string
  /**
   * Slack message template (optional - if not provided, uses rich blocks format)
   * Available variables: {{releaseTitle}}, {{projectName}}, {{newVersion}}, {{packageList}}, {{packageCount}}, {{changelog}}, {{releaseUrl}}, {{changelogUrl}}, {{contributors}}, {{packages}} (see `SocialTemplateVariables`)
   * @default undefined
   */
  slackMessage?: string
  /**
   * Changelog section title template
   * Available variables: {{oldVersion}}, {{newVersion}}, {{date}}
   * @default '{{oldVersion}}...{{newVersion}}'
   */
  changelogTitle?: string
}

export type HookType = 'before' | 'success' | 'error'
export type HookStep = 'bump' | 'changelog' | 'release-notes' | 'commit-and-tag' | 'provider-release' | 'publish' | 'push' | 'release' | 'social' | 'sync' | 'twitter' | 'slack' | 'teams'

/**
 * API tokens configuration
 */
export interface TokensConfig {
  /**
   * Registry token for publishing
   * Environment variables, in this order: RELIZY_NPM_TOKEN, NPM_TOKEN, NODE_AUTH_TOKEN
   */
  registry?: string
  /**
   * GitHub token for creating releases
   * Environment variables, in this order: RELIZY_GITHUB_TOKEN, GITHUB_TOKEN, GH_TOKEN
   */
  github?: string
  /**
   * GitLab token for creating releases
   * Environment variables, in this order: RELIZY_GITLAB_TOKEN, GITLAB_TOKEN, GITLAB_API_TOKEN, CI_JOB_TOKEN
   */
  gitlab?: string
  /**
   * Twitter API credentials for posting tweets
   * Environment variables: RELIZY_TWITTER_API_KEY, then TWITTER_API_KEY, and the same for
   * API_KEY_SECRET, ACCESS_TOKEN and ACCESS_TOKEN_SECRET
   */
  twitter?: {
    apiKey?: string
    apiKeySecret?: string
    accessToken?: string
    accessTokenSecret?: string
  }
  /**
   * Slack bot token for posting messages
   * Environment variables, in this order: RELIZY_SLACK_TOKEN, SLACK_TOKEN
   */
  slack?: string
  /**
   * AI provider credentials
   */
  ai?: {
    'claude-code'?: {
      apiKey?: string
      oauthToken?: string
    }
  }
}

/**
 * Third parameter of the function hooks of the steps, when the release is
 * known (in `relizy release`, and in the commands given a bump result)
 */
export interface HookContext {
  /**
   * Result of the bump of the release
   */
  bumpResult: BumpResultTruthy
  /**
   * The packages and versions of the release, by version group (in the
   * `twitter` and `slack` hooks, what the post announces)
   */
  release: ReleaseOverview
}

/**
 * Hooks configuration
 * Useful to run custom scripts before, after a step or on error
 */
export type HookConfig = {
  [K in `${HookType}:${HookStep}`]?: string | ((config: ResolvedRelizyConfig, dryRun: boolean, context?: HookContext) => any)
} & {
  'generate:changelog'?: (config: ResolvedRelizyConfig, dryRun: boolean, params: {
    commits: GitCommit[]
    changelog: string
  }) => string | void | null | undefined | Promise<string | void | null | undefined>
}

/**
 * The context of a custom commitlint rule
 */
export type CommitlintCustomRuleContext = CoreCommitlintCustomRuleContext<ResolvedRelizyConfig>

/**
 * How `relizy commitlint` lints the title of a pull/merge request, which becomes
 * the commit message of a squash merge:
 * - `auto`: from the merge method (`mergePreview.squash`, read from the provider
 *   with a token): a squash merge lints the title as errors and the commits as
 *   warnings (the merge does not keep them), a merge without squash does not
 *   lint the title, an unknown method lints it as warnings. On GitHub, the
 *   squash of a single commit takes its message, not the title: the title is not linted;
 * - `error`: lints the title, its problems fail the check;
 * - `warn`: lints the title, its problems never fail the check;
 * - `off`: does not lint the title.
 */
export type CommitlintTitleMode = 'auto' | 'error' | 'warn' | 'off'

/**
 * A rule written as a function. Returns `true` when the commit is valid, an
 * error message (or `false`) otherwise, or a commitlint-style `[valid, message?]`
 * tuple so `commitlint-plugin-function-rules` rules can be copied as is. It
 * receives the resolved relizy config in its context.
 */
export type CommitlintCustomRule = CoreCommitlintCustomRule<ResolvedRelizyConfig>

export interface CommitlintConfig {
  /**
   * Glob patterns of directories to treat as workspace packages for the scopes,
   * in addition to `monorepo.packages`, e.g. apps that are never released.
   * @example ['apps/*']
   */
  packages?: string[]
  /**
   * Scopes allowed in addition to the workspace packages (short name, full name
   * or folder) and the `scopeMap` keys. In standalone mode, scopes are free
   * unless this list is set.
   * @example ['ci', 'deps', 'release']
   */
  scopes?: string[]
  /**
   * Level and value of the built-in and custom rules.
   * @example { 'header-max-length': ['error', 200], 'scope-required': ['error', 'always'] }
   */
  rules?: CommitlintRulesConfig
  /**
   * Rules written as functions, keyed by name. Their level is set in `rules`
   * and defaults to `error`.
   */
  customRules?: Record<string, CommitlintCustomRule>
  /**
   * Messages to ignore, in addition to the default ones: a regular expression
   * tested against the header, or a function receiving the raw message.
   */
  ignores?: Array<RegExp | ((message: string) => boolean)>
  /**
   * Ignore merge commits, `fixup!`, `squash!` and `amend!` commits, and the
   * release commits of relizy.
   * @default true
   */
  defaultIgnores?: boolean
  /**
   * In the CI of a pull/merge request, lint its title, which becomes the
   * commit message of a squash merge: `'auto'` reads the merge method from
   * the provider, `'error'` and `'warn'` always lint it at this level, `'off'`
   * never lints it (see `CommitlintTitleMode`). `true` is `'error'`, `false`
   * is `'off'`. Overridden by `--title` and `--no-title`.
   * @default 'auto'
   */
  title?: CommitlintTitleMode | boolean
  /**
   * Tool checking the changelog entry of a commit, as written in the
   * changelogs (`body-changelog-lint`): the whole entry with ESLint, its code
   * blocks with oxc.
   * @default 'auto'
   */
  changelogLinter?: CommitlintChangelogLinter
  /**
   * URL printed with the errors, e.g. the commit guidelines of the team.
   */
  helpUrl?: string
}

/**
 * Relizy configuration
 * @see https://relizy.dev/config/overview
 */
/**
 * A named way of releasing (`beta`, `canary`, `latest`...): config options applied over the
 * config file when it is selected, with `--profile <name>` or the `profile` option.
 *
 * The precedence is: defaults, config file, profile, then the options of the run (the
 * CLI flags, the options of the API).
 */
export interface RelizyProfile {
  /**
   * What the profile is for, shown by `relizy` consumers that list the profiles
   */
  description?: string
  /**
   * Bump options of the profile, e.g. `{ type: 'prerelease', preid: 'beta' }`
   */
  bump?: BumpConfig
  /**
   * Changelog options of the profile
   */
  changelog?: ChangelogConfig
  /**
   * Publish options of the profile, e.g. `{ tag: 'beta' }`
   */
  publish?: PublishConfig
  /**
   * Release options of the profile, e.g. `{ canary: true }` or `{ social: false }`
   */
  release?: ReleaseConfig
  /**
   * Social media options of the profile
   */
  social?: SocialConfig
  /**
   * PR comment options of the profile
   */
  prComment?: PrCommentConfig
  /**
   * Branch sync options of the profile
   */
  sync?: SyncConfig
  /**
   * Release notes options of the profile
   */
  releaseNotes?: boolean | ReleaseNotesConfig
  /**
   * AI options of the profile
   */
  ai?: AIConfig
  /**
   * Safety check of the profile
   */
  safetyCheck?: boolean
}

export type OnRewrittenTag = 'prompt' | 'ephemeral' | 'rebind' | 'error'

export interface RelizyConfig {
  /**
   * Project name
   * Useful for tweet and slack posts
   */
  projectName?: string

  /**
   * Commit types: the title of their section in the changelog and the bump
   * they trigger (`semver`: `major`, `minor` or `patch`, none to only list
   * them in the changelog). `false` leaves the commits of the type out of the
   * changelog and of the bump.
   */
  types?: Record<string, {
    title: string
    semver?: SemverBumpType
  } | false>

  /**
   * Keep the `chore(deps)` commits (the dependency updates of Renovate,
   * Dependabot...) like the other `chore` commits: in the changelogs, and in
   * the bump when `chore` has a `semver`. The `chore(release)` commits are
   * always left out.
   * @default false
   */
  includeDepsCommits?: boolean

  /**
   * Current working directory
   * @default process.cwd()
   */
  cwd?: string
  /**
   * Start tag
   */
  from?: string
  /**
   * End tag
   */
  to?: string
  /**
   * Renames the scopes of the commits in the changelog (`{ ui: 'components' }`).
   * Its keys are also allowed scopes for `relizy commitlint`.
   * @default {}
   */
  scopeMap?: Record<string, string>
  /**
   * Authors (names or emails) left out of the contributors of the changelog,
   * e.g. `['dependabot[bot]']`.
   * @default []
   */
  excludeAuthors?: string[]
  /**
   * Do not list the contributors in the changelog.
   * @default false
   */
  noAuthors?: boolean
  /**
   * Do not show the emails of the contributors in the changelog.
   */
  hideAuthorEmail?: boolean
  /**
   * Sign the release tags with GPG (`git tag -s`).
   */
  signTags?: boolean
  /**
   * Co-author of the commits relizy writes (`Co-authored-by` trailer): the release
   * commit, the merge commit of a branch sync and the merge of a rejected push. `true`
   * credits relizy (`relizy[bot] <noreply@relizy.dev>`), `{ name, email }` another
   * identity instead, e.g. the application running relizy, `false` nobody. The author
   * of the commits does not change. A name with `[bot]` is never listed in the
   * contributors of the changelog.
   * @default true
   */
  coAuthor?: boolean | GitIdentity
  /**
   * The credit at the end of what relizy publishes: the comments of the pull requests,
   * the pull requests of a branch sync, the notes of the provider releases, the summary
   * of the CI job, the Slack messages (without `template`) and the Teams cards (as a link, without
   * the logo). Never in the `CHANGELOG.md` files nor the tweets. `true` credits relizy,
   * `{ name, url, logo }` another tool instead, e.g. the application running relizy,
   * `false` nobody.
   * @default true
   */
  credit?: boolean | Credit
  /**
   * Monorepo config
   */
  monorepo?: MonorepoConfig
  /**
   * Repo config
   */
  repo?: RepoConfig
  /**
   * Templates config
   */
  templates?: TemplatesConfig
  /**
   * Bump config
   */
  bump?: BumpConfig
  /**
   * Publish config
   */
  publish?: PublishConfig
  /**
   * Changelog config
   */
  changelog?: ChangelogConfig
  /**
   * Release config
   */
  release?: ReleaseConfig
  /**
   * Social media configuration
   */
  social?: SocialConfig
  /**
   * PR comment configuration
   */
  prComment?: PrCommentConfig
  /**
   * Where each released branch is merged after the release (`release.sync`)
   * and with `relizy sync`: `main` into `develop` with `{ rules: [{ from: 'main', to: ['develop'] }] }`
   */
  sync?: SyncConfig
  /**
   * Merge preview of a pull request (`relizy merge-preview`): what
   * its merge releases, posted before the merge
   */
  mergePreview?: MergePreviewConfig
  /**
   * API tokens configuration
   */
  tokens?: TokensConfig
  /**
   * Release notes for the users of a product, next to the changelogs. `true` writes one note for the
   * whole project, with the defaults.
   * @default false
   */
  releaseNotes?: boolean | ReleaseNotesConfig
  /**
   * AI-powered changelog and release notes configuration
   */
  ai?: AIConfig
  /**
   * Hooks config
   */
  hooks?: HookConfig
  /**
   * Named ways of releasing (`beta`, `canary`, `latest`...), selected with
   * `relizy release --profile <name>` or the `profile` option of the API. A profile
   * sets config options (`bump`, `publish`, `release`...) over the config file,
   * the flags of the command still win over it.
   * @example { beta: { description: 'Prerelease for testers', bump: { type: 'prerelease', preid: 'beta' }, publish: { tag: 'beta' } } }
   */
  profiles?: Record<string, RelizyProfile>
  /**
   * Commit message linter (`relizy commitlint`) config
   * @see https://relizy.dev/commitlint/
   */
  commitlint?: CommitlintConfig
  /**
   * Set log level
   * @default 'default'
   */
  logLevel?: RelizyLogLevel
  /**
   * Global safety check. The safety check will verify if tokens or others required for release are set (depends on the release options)
   * @default true
   */
  safetyCheck?: boolean
  /**
   * Detect when the resolved `from` tag points to a commit that is no longer
   * reachable from `to` (typically because the history was rebased after the
   * tag was created). When enabled, relizy explains the situation and either
   * prompts or auto-corrects, avoiding bloated changelogs and over-bumping.
   * @default true
   */
  detectRewrittenTags?: boolean
  /**
   * Strategy applied when a rewritten/orphaned `from` tag is detected.
   * Defaults to `prompt` interactively, or `ephemeral` when non-interactive
   * (`--yes` / no TTY / CI).
   * - `prompt`: interactive selection.
   * - `ephemeral`: use the reachable equivalent commit for this run only.
   * - `rebind`: move the local tag onto the equivalent commit (no push).
   * - `error`: throw and stop.
   */
  onRewrittenTag?: OnRewrittenTag
}
