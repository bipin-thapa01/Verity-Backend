import axios from 'axios';

const REVIEW_API = 'https://my.daraz.com.np/pdp/review/getReviewList';
const PAGE_SIZE = 20;
const MAX_PAGES = 100;
const PAGE_CONCURRENCY = 3;

const makeReviewResponseError = (data) => {
  const responseCode = Array.isArray(data?.ret) ? data.ret[0] : null;
  const challengeUrl = data?.data?.url;
  const blockedByValidation = responseCode === 'FAIL_SYS_USER_VALIDATE'
    || (typeof challengeUrl === 'string' && /\/punish\?|captcha/i.test(challengeUrl));

  const error = new Error(
    blockedByValidation
      ? 'Daraz is blocking automated review requests with its validation challenge.'
      : 'Daraz returned an unexpected reviews response.',
  );
  error.code = blockedByValidation ? 'DARAZ_REVIEWS_BLOCKED' : 'DARAZ_REVIEWS_RESPONSE_INVALID';
  error.upstreamCode = responseCode;
  return error;
};

const fetchReviewPage = async (itemId, pageNo) => {
  const { data } = await axios.get(REVIEW_API, {
    params: {
      itemId,
      pageSize: PAGE_SIZE,
      filter: 0,
      sort: 0,
      pageNo,
    },
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0',
    },
    timeout: 15000,
  });

  if (data?.success !== true || !Array.isArray(data?.model?.items)) {
    throw makeReviewResponseError(data);
  }

  return data.model;
};

const scrapeDarazReviews = async (itemId) => {
  const firstPage = await fetchReviewPage(itemId, 1);
  const totalPages = Number(firstPage.paging?.totalPages);
  const pageCount = Number.isInteger(totalPages) && totalPages > 0
    ? totalPages
    : (firstPage.items.length < PAGE_SIZE ? 1 : null);

  if (pageCount === null) {
    throw new Error('Daraz did not provide pagination details for reviews.');
  }
  if (pageCount > MAX_PAGES) {
    const error = new Error(`Product has too many review pages to fetch (maximum ${MAX_PAGES}).`);
    error.code = 'REVIEWS_PAGE_LIMIT';
    throw error;
  }

  const models = [firstPage];
  for (let startPage = 2; startPage <= pageCount; startPage += PAGE_CONCURRENCY) {
    const pageNumbers = Array.from(
      { length: Math.min(PAGE_CONCURRENCY, pageCount - startPage + 1) },
      (_, index) => startPage + index,
    );
    const nextPages = await Promise.all(pageNumbers.map((pageNo) => fetchReviewPage(itemId, pageNo)));
    models.push(...nextPages);
  }

  const comments = models.flatMap((model) => model.items)
    .map((review) => ({
      rating: review.rating ?? null,
      title: review.reviewTitle ?? null,
      comment: typeof review.reviewContent === 'string' ? review.reviewContent.trim() : '',
      date: review.reviewTime ?? null,
      reviewer: review.buyerName ?? null,
      isAnonymous: review.isAnonymous ?? null,
      images: Array.isArray(review.images)
        ? review.images.map((image) => image?.url).filter(Boolean)
        : [],
    }))
    .filter((review) => review.comment || review.title);

  return {
    itemId,
    productName: firstPage.item?.itemTitle ?? null,
    averageRating: firstPage.ratings?.average ?? null,
    reviewCount: firstPage.ratings?.reviewCount ?? null,
    commentCount: comments.length,
    comments,
  };
};

export default scrapeDarazReviews;
