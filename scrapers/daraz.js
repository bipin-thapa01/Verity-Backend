import axios from 'axios';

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

  return data['mods']['listItems'];
};

export default scrapeDaraz;
