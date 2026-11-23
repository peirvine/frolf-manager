/* eslint-disable array-callback-return */
import axios, { type AxiosRequestConfig } from 'axios'
import { SignJWT, importPKCS8 } from 'jose';

const sheetID = process.env.REACT_APP_SHEET_ID
const rankingsRange = process.env.REACT_APP_SHEET_RANKINGS_RANGE
const historyRange = process.env.REACT_APP_SHEET_HISTORICAL_RANGE
const scorecardRange = process.env.REACT_APP_SHEET_SCORECARD_RANGE
const privateKey = process.env.REACT_APP_GOOGLE_PRIVATE_KEY
const now = new Date().getTime() / 1000;
const oneHour = 60 * 60;
const expireTime = now + oneHour;

// A sheet's values as Google returns them
export interface SheetValues {
  values?: Array<Array<string | number>>
}

// One row of the old rankings history sheet
export interface HistoricalRanking {
  name: string | number
  alex: string | number
  benton: string | number
  greg: string | number
  jimmy: string | number
  lane: string | number
  peter: string | number
  rob: string | number
  samir: string | number
}

// A card the sheet needs: the course, layout, par and each player's total (the Par row carries the hole count)
export interface SheetCard {
  course: string
  layout: string
  par: string
  playerArray: Array<{ player: string; total?: string; holes?: string[] }>
}

async function getBearer(): Promise<string | undefined> {
  const data = {
    iss: process.env.REACT_APP_GOOGLE_SERVICE_ACCOUNT,
    iat: now,
    exp: expireTime,
    scope: "https://www.googleapis.com/auth/drive",
    aud: "https://oauth2.googleapis.com/token",
  }
  const importedPrivateKey = await importPKCS8(String(privateKey).replaceAll('\\n','\n'), 'RS256');
  const jwt = await new SignJWT(data).setProtectedHeader({ alg: 'RS256', typ: "JWT" }).sign(importedPrivateKey);
  return getOAuthToken(jwt)
}

function getOAuthToken(jwt: string): Promise<string | undefined> {
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' }
  const res = axios.post<{ access_token: string }>("https://oauth2.googleapis.com/token?grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=" + jwt, headers)
    .then(function (response) {
      // handle success
      return response.data.access_token
    })
    .catch(function (error) {
      // handle error
      return undefined
    })
  return res
}


export async function getRankingsFromGoogle (): Promise<SheetValues | unknown> {
  const bearer = await getBearer()
  return google2(bearer)
}

function google2 (bearer: string | undefined): Promise<SheetValues | unknown> {
  var options: AxiosRequestConfig = {
    method: 'GET',
    url: 'https://sheets.googleapis.com/v4/spreadsheets/'+sheetID+'/values/'+rankingsRange,
    params: {
      dateTimeRenderOption: 'FORMATTED_STRING',
      majorDimension: 'ROWS',
      valueRenderOption: 'FORMATTED_VALUE'
    },
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + bearer
    }
  };
  return axios.request<SheetValues>(options).then(function (response) {
    return response.data
  }).catch(function (error: unknown) {
    console.error(error);
    return error
  });
}

export async function addScorecardToGoogle (card: SheetCard): Promise<boolean> {
  const bearer = await getBearer()
  return saveToGoogle(card, bearer)
}

function saveToGoogle(card: SheetCard, bearer: string | undefined): Promise<boolean> {
  const newCard = parseCard(card)
  var options: AxiosRequestConfig = {
    method: 'POST',
    url: 'https://sheets.googleapis.com/v4/spreadsheets/'+sheetID+'/values/'+scorecardRange+':append',
    params: {
      includeValuesInResponse: false,
      insertDataOption: 'OVERWRITE',
      responseDateTimeRenderOption: 'FORMATTED_STRING',
      responseValueRenderOption: 'FORMATTED_VALUE',
      valueInputOption: 'RAW'
    },
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + bearer
    },
    data: {
      values: newCard
    }
  };
  return axios.request(options).then(function (response) {
    return true
  }).catch(function (error) {
    console.error(error);
    return false
  });
}

function parseCard(card: SheetCard): Array<Array<string | number>> {
  let playerScores: Record<string, string | number> = {
    alex: '',
    benton: '',
    greg: '',
    jimmy: '',
    lane: '',
    peter: '',
    rob: '',
    samir: '',
  }
  const numHoles = (card.playerArray[0].holes ?? []).length

  card.playerArray.map(x => {
    const player = x.player
    const total = parseInt(x.total ?? "")
    if ("alex oelke".match(player.toLowerCase())) {
      playerScores["alex"] = total
    }
    if ("benton campbell".match(player.toLowerCase())) {
      playerScores["benton"] = total
    }
    if ("greg ledray".match(player.toLowerCase())) {
      playerScores["greg"] = total
    }
    if ("jimmy donadio".match(player.toLowerCase())) {
      playerScores["jimmy"] = total
    }
    if ("lane scherber".match(player.toLowerCase())) {
      playerScores["lane"] = total
    }
    if ("peter irvine".match(player.toLowerCase())) {
      playerScores["peter"] = total
    }
    if ("robert renkor".match(player.toLowerCase()) || "rob renkor".match(player.toLowerCase())) {
      playerScores["rob"] = total
    }
    if ("samir ramakrishnan".match(player.toLowerCase())) {
      playerScores["samir"] = total
    }
  })
  
  return [[ card.course, card.layout, parseInt(card.par), numHoles].concat(Object.values(playerScores))]
}



/* Elo Tracking */

export async function getHistoricalRankingsFromGoogle (): Promise<HistoricalRanking[] | undefined> {
  const bearer = await getBearer()
  return historical(bearer)
}

function historical(bearer: string | undefined): Promise<HistoricalRanking[] | undefined> {
  var options: AxiosRequestConfig = {
    method: 'GET',
    url: 'https://sheets.googleapis.com/v4/spreadsheets/'+sheetID+'/values/'+historyRange,
    params: {
      dateTimeRenderOption: 'FORMATTED_STRING',
      majorDimension: 'ROWS',
      valueRenderOption: 'FORMATTED_VALUE'
    },
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + bearer
    }
  };
  return axios.request<SheetValues>(options).then(function (response) {
    const data = response.data.values ?? []
    let graphArray: HistoricalRanking[] = []
    data.map(course => {
      const output: HistoricalRanking = {
        name: course[0],
        alex: course[1],
        benton: course[2],
        greg: course[3],
        jimmy: course[4],
        lane: course[5],
        peter: course[6],
        rob: course[7],
        samir: course[8]
      }
      graphArray.push(output)
    })
    return graphArray
  }).catch(function (error) {
    console.error(error);
    return undefined
  });
}
