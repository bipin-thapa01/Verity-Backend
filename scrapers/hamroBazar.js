import axios from 'axios';
import { trustScore } from '../scoreCalc/score.js';

const SEARCH_PAGE_URL = 'https://hamrobazaar.com/search/product';
const SEARCH_API_URL = 'https://hamrobazaar.com/api/products/search';
const PAGE_SIZE = 30;

const getDeviceId = async (searchKey) => {
  const { headers } = await axios.get(SEARCH_PAGE_URL, {
    params: { q: searchKey, Latitude: 0, Longitude: 0 },
    timeout: 15000,
  });

  const cookies = headers['set-cookie'] ?? [];
  const deviceCookie = cookies
    .map((cookie) => cookie.match(/(?:^|;\s*)deviceId=([^;]+)/i)?.[1])
    .find(Boolean);

  if (!deviceCookie) {
    throw new Error('Hamrobazaar did not provide the required deviceId cookie.');
  }

  return deviceCookie;
};

const formatPrice = (price) => (
  typeof price === 'number' ? `Rs. ${new Intl.NumberFormat('en-IN').format(price)}` : null
);

const mapProduct = (product) => {
  const itemId = product.id;
  const sellerRating = product.creatorInfo?.averageRate ?? null;
  const sellerRatingCount = product.creatorInfo?.totalRating ?? 0;
  const priceShow = formatPrice(product.price);
  const condition = Number(product.condition);
  const hasCondition = Number.isInteger(condition) && condition >= 1 && condition <= 4;

  const mappedProduct = {
    name: product.name,
    itemId,
    image: product.imageUrl ?? product.productMedia?.[0]?.locationKey ?? null,
    price: product.price ?? null,
    priceShow,
    description: product.description ?? '',
    category: product.categoryName ?? null,
    ...(hasCondition ? { condition } : {}),
    negotiable: product.negotiable ?? null,
    delivery: product.delivery ?? null,
    sellerName: product.creatorInfo?.createdByName ?? null,
    ...(sellerRating > 0 && sellerRatingCount > 0 ? { sellerRating, sellerRatingCount } : {}),
    ...(product.creatorInfo?.badgeLabel === 'Verified' ? { sellerVerified: true } : {}),
    createdTime: product.createdTime ?? null,
    itemUrl: itemId ? `https://hamrobazaar.com/detail/${itemId}` : null,
    trustScore: trustScore({
      priceShow,
      ratingScore: sellerRating,
      review: sellerRatingCount,
      ...(hasCondition ? { condition } : {}),
    }),
  };

  return Object.fromEntries(
    Object.entries(mappedProduct).filter(([, value]) => value !== null && value !== ''),
  );
};

const scrapeHamroBazar = async (searchKey, pageNumber = 1) => {
  const deviceId = await getDeviceId(searchKey);
  const url = new URL(SEARCH_PAGE_URL);
  url.searchParams.set('q', searchKey);
  url.searchParams.set('Latitude', '0');
  url.searchParams.set('Longitude', '0');

  const { data } = await axios.post(SEARCH_API_URL, {
    pageNumber,
    pageSize: PAGE_SIZE,
    latitude: 0,
    longitude: 0,
    deviceId,
    isHBSelect: false,
    deviceSource: 'web',
    searchParams: {
      searchValue: searchKey,
      searchBy: '',
      searchByDistance: 0,
    },
    filterParams: {
      condition: 0,
      priceFrom: 0,
      priceTo: 0,
      isPriceNegotiable: null,
      category: '',
      categoryIds: '',
      brand: '',
      brandIds: '',
      advanceFilter: '',
    },
    sortParam: 0,
  }, {
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Origin: 'https://hamrobazaar.com',
      Referer: url.toString(),
      Cookie: `deviceId=${deviceId}`,
    },
    timeout: 20000,
  });

  if (data?.status?.status === false) {
    const message = data.status.message?.[0];
    throw new Error(`Hamrobazaar search rejected the request: ${JSON.stringify(message ?? data.status)}`);
  }

  if (!Array.isArray(data?.data)) {
    throw new Error('Unexpected response from Hamrobazaar: product list is missing.');
  }

  return data.data.map(mapProduct);
};

export default scrapeHamroBazar;
