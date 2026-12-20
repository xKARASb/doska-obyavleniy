export function postLimit(
  unlimited: boolean,
  fresh: boolean,
  maxPosts: number,
  newLimit: number,
) {
  return unlimited
    ? Number.POSITIVE_INFINITY
    : fresh
      ? Math.min(maxPosts, newLimit)
      : maxPosts;
}
