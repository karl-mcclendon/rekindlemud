# Contributing to RekindleMUD

The maintainer sets the roadmap and decides which changes to merge case
by case. These guidelines apply to this project's pull requests. You can
develop your own fork under the [project license](LICENSE).

## Share feedback

Use [GitHub Issues](https://github.com/karl-mcclendon/rekindlemud/issues)
to report a bug or suggest a feature.

- For a bug, include the commit, steps to reproduce, expected behavior and
  actual result. For a rendering issue, include the browser, OS and GPU.
- For a feature, describe what a player, world builder or server operator
  wants to do and where the current game falls short.

Keep save databases, account details and session cookies out of reports
and pull requests. Report suspected vulnerabilities
[privately](SECURITY.md).

## Propose a change

If you want to contribute a fix, feature, area or asset, discuss your
approach with the maintainer in a new or existing issue before starting
work. For a new area, explain what players can do there and how it fits
the surrounding world. For architectural changes, describe the problem
and the impact on existing servers and saves.

Documentation corrections can go straight to a pull request.

## Verify a change

Keep each pull request focused on one outcome. Link any related discussion
and describe what changed, what you tested and any gaps.

- Run `make test` for code changes. Add a regression test for a bug fix
  when practical. Use [`make qa`](README.md#development) for changes that
  affect multiplayer, the browser client or the editor.
- Play through map changes in the [editor](README.md#edit-the-map) using
  **Game** mode. Check that players can reach the affected locations.
- For art or UI changes, follow the [art direction and visual review](AGENTS.md)
  and include screenshots of the change in context.

## Contribution terms

Contribute under the project's [Apache License, Version 2.0](LICENSE).
Submit only material you have the right to contribute. Identify any
third-party sources and their licenses. Describe any AI-generated material
you include and how you reviewed it.
