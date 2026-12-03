import axios from 'axios';
import { trustScore } from '../scoreCalc/score.js';

const scrapeDaraz = async (searchKey, page = 1) => {
  const { data } = await axios.get('https://www.daraz.com.np/catalog/', {
    params: {
      ajax: 'true',
      isFirstRequest: 'true',
      page,
      q: searchKey,
    },
    headers: {
      Accept: 'application/json',
    },
  });

  const listItems = data?.mods?.listItems;
  if (!Array.isArray(listItems)) {
    throw new Error('Unexpected response from Daraz: product list is missing.');
  }

  const filteredData = listItems.map((item) => ({
    name: item.name,
    itemId: item.itemId,
    image: item.image,
    priceShow: item.priceShow,
    discount: item.discount,
    ratingScore: item.ratingScore,
    review: item.review,
    sellerName: item.sellerName,
    location: item.location,
    inStock: item.inStock,
    originalPrice: item.originalPrice,
    itemSoldCntShow: item.itemSoldCntShow,
    itemUrl: item.itemUrl,
    trustScore: trustScore({
      priceShow: item.priceShow,
      discount: item.discount,
      ratingScore: item.ratingScore,
      review: item.review,
      originalPrice: item.originalPrice,
      itemSoldCntShow: item.itemSoldCntShow,
    }),
  }));

  return filteredData;
};

export default scrapeDaraz;
