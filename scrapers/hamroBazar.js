import axios from 'axios';

const scrapeHamroBazar = async (searchKey, pageNumber = 1) => {
  try{
    const {data} = await axios.post('https://hamrobazaar.com/api/products/search', {
      pageNumber,
      pageSize: 27,
      latitude: 0,
      longitude: 0,
      searchParams: {searchValue: searchKey, searchBy: '', searchByDistance: 0,
      },
      headers: {
        Accept: '*/*',
      }
    });
    return data;
  }
  catch (e){
    if(axios.isAxiosError(e)){
      console.error('status: ', e.response?.status);
      console.error(String(JSON.stringify(e.response?.data)));
    }
    throw e;
  }
};

export default scrapeHamroBazar;