// Runs one community op (CommunityOpSchema) against the signed-in rider's
// cloud client. Main (the Mac) and the page (web, iPhone) both answer the
// 'community' channel through here.
import type { CommunityOp } from '@shared/ipc/contract'
import type { ActivityPush } from '@core/community/activity'
import { readRaceCard } from '@core/crew-race/card'
import { readCourse, type SharedCourse } from '@core/crew-race/course'
import { readInfo } from '@core/crew-race/info'
import type { CommunityApi, ProfilePush } from './community'

const refuseCourse = (c: SharedCourse | null): SharedCourse => {
  if (!c) throw new Error('That course isn’t one this app can read.')
  return c
}

export async function runCommunityOp(api: CommunityApi, op: CommunityOp): Promise<unknown> {
  switch (op.op) {
    case 'profile':
      return api.profile()
    case 'saveProfile':
      // the card's shape is the rider's own (core/community/profile-card.ts); friends read it through readCard
      // (left out, the card already in the cloud stays as it is)
      return api.saveProfile({
        ...op.profile,
        status: op.profile.status ?? null,
        card: op.profile.card as unknown as ProfilePush['card'],
        avatar: op.profile.avatar as unknown as ProfilePush['avatar'],
      })
    case 'friends':
      return api.friends()
    case 'addFriend':
      return api.addFriend(op.who)
    case 'askCrewmate':
      return api.askCrewmate(op.other)
    case 'crewmates':
      return api.crewmates()
    case 'searchRiders':
      return api.searchRiders(op.query)
    case 'askRider':
      return api.askRider(op.other)
    case 'answerFriend':
      return api.answerFriend(op.from, op.accept)
    case 'removeFriend':
      return api.removeFriend(op.other)
    case 'publish':
      // the shape and size are checked by CommunityOpSchema; the ride page is the rider's own
      return api.publish(op.activities as unknown as ActivityPush[], op.how ?? 'upsert')
    case 'unpublish':
      return api.unpublish(op.rideIds)
    case 'joinedAt':
      return api.joinedAt()
    case 'unpublishSynced':
      return api.unpublishSynced()
    case 'unpublishGarmin':
      return api.unpublishGarmin()
    case 'unpublishSessions':
      return api.unpublishSessions()
    case 'publishSports':
      return api.publishSports(op.rows)
    case 'unpublishSports':
      return api.unpublishSports(op.shareIds)
    case 'garminRows':
      return api.garminRows()
    case 'dropGarminCopies':
      return api.dropGarminCopies(op.shareIds, op.shape, op.noHr)
    case 'sportShares':
      return api.sportShares(op.from, op.to, op.userId, op.feed ?? false)
    case 'garminShare':
      return api.garminShare(op.id, op.from)
    case 'activities':
      return api.activities(op.from, op.to)
    case 'feed':
      return api.feed(op.limit, op.before)
    case 'riderActivities':
      return api.riderActivities(op.userId, op.filter, op.limit, op.before, op.hide ?? [])
    case 'ride':
      return api.ride(op.activityId)
    case 'rideStreams':
      return api.rideStreams(op.activityId)
    case 'kudos':
      return api.kudos(op.activityId, op.on, op.of)
    case 'comment':
      return api.comment(op.activityId, op.body, op.of)
    case 'deleteComment':
      return api.deleteComment(op.id)
    case 'entries':
      return api.entries(op.challengeIds)
    case 'join':
      return api.join(op.challengeId, op.on)
    case 'report':
      return api.report(op.kind, op.targetId, op.reason, op.note)
    case 'block':
      return api.block(op.other)
    case 'unblock':
      return api.unblock(op.other)
    case 'blocks':
      return api.blocks()
    case 'agreeToTerms':
      return api.agreeToTerms(op.version)
    case 'markSeen':
      return api.markSeen(op.on)
    case 'setRiding':
      return api.setRiding(op.on)
    case 'rideWithFriends':
      return api.rideWithFriends(op.on, op.watts, op.paused)
    case 'friendsRidingWithFriends':
      return api.friendsRidingWithFriends()
    case 'ridingBeside':
      return api.ridingBeside(op.rider)
    case 'rideTextsAvailable':
      return api.texts.available()
    case 'rideTexts':
      return api.texts.me()
    case 'rideTextsSet':
      return api.texts.set(op.on, op.tellFriends, op.zone)
    case 'rideTextsForget':
      return api.texts.forget()
    case 'rideTextsCode':
      return api.texts.sendCode(op.phone)
    case 'rideTextsVerify':
      return api.texts.verify(op.code, op.zone)
    case 'pushRegister':
      return api.texts.pushRegister(op.kind, op.endpoint, op.p256dh, op.auth, op.zone)
    case 'pushUnregister':
      return api.texts.pushUnregister(op.endpoint)
    case 'alertClaim':
      return api.texts.alertClaim(op.riders, op.zone)
    case 'pushRegistered':
      return api.texts.pushRegistered(op.endpoint)
    case 'riderProfile':
      return api.riderProfile(op.userId)
    case 'riderAvatar':
      return api.riderAvatar(op.userId)
    case 'hogbucksMe':
      return api.hogbucks.me(op.feed ?? true)
    case 'hogbucksLedger':
      return api.hogbucks.ledger(op.before, op.limit)
    case 'hogbucksPaidRefs':
      return api.hogbucks.paidRefs(op.since)
    case 'hogbucksEarn':
      return api.hogbucks.earn(op.kind, op.key, op.zoneS, op.basis, op.max)
    case 'hogbucksInvites':
      return api.hogbucks.invites()
    case 'hogbucksFtp':
      return api.hogbucks.ftp(op.key)
    case 'hogbucksCard':
      return api.hogbucks.card(op.userId)
    case 'hogbucksPrices':
      return api.hogbucks.prices()
    case 'hogbucksOwned':
      return api.hogbucks.owned()
    case 'hogbucksBuy':
      return api.hogbucks.buy(op.item, op.key)
    case 'hogbucksUse':
      return api.hogbucks.use(op.item, op.key)
    case 'hogbucksBurn':
      return api.hogbucks.burn(op.amount, op.key)
    case 'hogbucksSend':
      return api.hogbucks.send(op.rider, op.item, op.amount, op.key)
    case 'hogbucksWatchMode':
      return api.hogbucks.watchMode(op.mode)
    case 'hogbucksFeedPet':
      return api.hogbucks.feedPet(op.pet, op.key)
    case 'hogbucksDietPet':
      return api.hogbucks.dietPet(op.pet, op.key)
    case 'hogbucksTossTreat':
      return api.hogbucks.tossTreat(op.rider, op.amount, op.key)
    case 'hogbucksWatchTreats':
      return api.hogbucks.watchTreats()
    case 'hogbucksDare':
      return api.hogbucks.dare(op.rider, op.item, op.double, op.stake, op.key)
    case 'hogbucksStorm':
      return api.hogbucks.storm(op.rider, op.amount, op.key)
    case 'hogbucksDareGate':
      return api.hogbucks.dareGate(op.open, op.shield, op.budget, op.offer)
    case 'hogbucksDareStart':
      return api.hogbucks.dareStart(op.id)
    case 'hogbucksDareResult':
      return api.hogbucks.dareResult(op.id, op.result)
    case 'hogbucksDaresMine':
      return api.hogbucks.daresMine(op.since)
    case 'hogbucksDareWire':
      return api.hogbucks.dareWire()
    case 'usageTrack':
      return api.usage.track(op.platform, op.version, op.session, op.events)
    case 'usageOn':
      return api.usage.on()
    case 'usageSet':
      return api.usage.set(op.on)
    case 'usageIsAdmin':
      return api.usage.isAdmin()
    case 'usageReport':
      return api.usage.report()
    case 'hogbucksBoar':
      return api.hogbucks.boar(op.rider, op.item, op.double, op.stake, op.key)
    case 'hogbucksStampede':
      return api.hogbucks.stampede(op.rider, op.amount, op.key)
    case 'hogbucksBoarResult':
      return api.hogbucks.boarResult(op.id, op.result)
    case 'hogbucksBoarWire':
      return api.hogbucks.boarWire()
    case 'hogbucksBoarCounts':
      return api.hogbucks.boarCounts(op.userId)
    case 'hogbucksBoarsMine':
      return api.hogbucks.boarsMine(op.since)
    case 'hogbucksShaveBlocked':
      return api.hogbucks.shaveBlocked()
    case 'game':
      return api.game.run(op.call)
    case 'hogbucksBoards':
      return api.hogbucksSocial.boards(op.period)
    case 'hogbucksWeek':
      return api.hogbucksSocial.week(op.from)
    case 'hogbucksYear':
      return api.hogbucksSocial.year(op.userId, op.year)
    case 'hogbucksSocialCard':
      return api.hogbucksSocial.card(op.userId)
    case 'hogbucksMyFlair':
      return api.hogbucks.myFlair()
    case 'hogbucksWear':
      return api.hogbucks.wear(op.slot, op.item)
    case 'hogbucksBribe':
      return api.hogbucks.bribe(op.what, op.coach, op.key)
    case 'hogbucksRoast':
      return api.hogbucks.roast(op.friend, op.coach, op.line, op.key)
    case 'hogbucksRoastsWaiting':
      return api.hogbucks.roastsWaiting()
    case 'hogbucksRoastPlayed':
      return api.hogbucks.roastPlayed(op.id)
    case 'hogbucksRoastMode':
      return api.hogbucks.roastMode(op.mode)
    case 'hogbucksRoastsBack':
      return api.hogbucks.roastsBack()
    case 'hogbucksSillyRoad':
      return api.hogbucks.sillyRoad()
    case 'hogbucksShowcase':
      return api.hogbucks.showcase(op.userId)
    case 'hogbucksNameSet':
      return api.hogbucks.nameSet(op.kind, op.name, op.course, op.climb)
    case 'hogbucksStatueSet':
      return api.hogbucks.statueSet(op.course, op.atM)
    case 'hogbucksBoardBuy':
      return api.hogbucks.boardBuy(op.friend, op.words, op.key)
    case 'hogbucksBoardDown':
      return api.hogbucks.boardDown(op.id)
    case 'hogbucksBoardsMine':
      return api.hogbucks.boardsMine()
    case 'hogbucksMyBets':
      return api.hogbucks.myBets()
    case 'hogbucksChallenge':
      return api.hogbucks.challenge(op.other, op.metric, op.stake, op.key)
    case 'hogbucksAnswerChallenge':
      return api.hogbucks.answerChallenge(op.bet, op.accept)
    case 'hogbucksPostBounty':
      return api.hogbucks.postBounty(op.crew, op.metric, op.stake, op.key)
    case 'hogbucksEnterBounty':
      return api.hogbucks.enterBounty(op.bet)
    case 'hogbucksCallShot':
      return api.hogbucks.callShot(op.metric, op.value, op.stake, op.crew, op.key)
    case 'hogbucksCancelBet':
      return api.hogbucks.cancelBet(op.bet)
    case 'hogbucksSettle':
      return api.hogbucks.settle(op.bet)
    case 'hogbucksSetHouse':
      return api.hogbucks.setHouse(op.on)
    case 'hogbucksBigHog':
      return api.hogbucks.bigHog()
    case 'hogbucksBigHogUnlocks':
      return api.hogbucks.bigHogUnlocks()
    case 'hogbucksFeedBigHog':
      return api.hogbucks.feedBigHog(op.amount, op.key)
    case 'hogbucksCrew':
      return api.hogbucks.crew(op.crew)
    case 'hogbucksCrewDues':
      return api.hogbucks.crewDues(op.crew, op.amount, op.key)
    case 'hogbucksCrewBuy':
      return api.hogbucks.crewBuy(op.crew, op.item, op.key)
    case 'hogbucksRaceFinish':
      return api.hogbucks.raceFinish(op.race)
    case 'hogbucksHypeChip':
      return api.hogbucks.hypeChip(op.rider, op.amount, op.lengthS, op.key)
    case 'hogbucksHypeSettle':
      return api.hogbucks.hypeSettle(op.hype)
    case 'hogbucksMyHype':
      return api.hogbucks.myHype()
    case 'wave':
      return api.wave(op.to, op.back)
    case 'waves':
      return api.waves(op.since)
    case 'friendsNow':
      return api.friendsNow()
    case 'kudosCounts':
      return api.kudosCounts(op.other)
    case 'inboxActivity':
      return api.inboxActivity(op.since)
    case 'feedRide':
      return api.feedRide(op.activityId)
    case 'react':
      return api.react(op.activityId, op.kind, op.on, op.of)
    case 'duels':
      return api.duels()
    case 'startDuel':
      return api.startDuel(op.opponent, op.metric, op.startsAt, op.endsAt)
    case 'answerDuel':
      return api.answerDuel(op.id, op.accept)
    case 'cancelDuel':
      return api.cancelDuel(op.id)
    case 'duelScores':
      return api.duelScores(op.ids)
    case 'cheers':
      return api.cheers()
    case 'sendCheer':
      return api.sendCheer(op.to, op.raceOn, op.raceName, op.body)
    case 'deleteCheer':
      return api.deleteCheer(op.id)
    case 'gifts':
      return api.gifts()
    case 'sendGift':
      return api.sendGift(op.to, op.workout, op.name, op.note)
    case 'answerGift':
      return api.answerGift(op.id, op.accept)
    case 'deleteGift':
      return api.deleteGift(op.id)
    case 'crews':
      return api.crews()
    case 'createCrew':
      return api.createCrew(op.name)
    case 'inviteToCrew':
      return api.inviteToCrew(op.crew, op.user)
    case 'answerCrew':
      return api.answerCrew(op.crew, op.accept)
    case 'crewCode':
      return api.crewCode(op.crew)
    case 'resetCrewCode':
      return api.resetCrewCode(op.crew)
    case 'joinCrewByCode':
      return api.joinCrewByCode(op.code)
    case 'removeFromCrew':
      return api.removeFromCrew(op.crew, op.user)
    case 'makeCrewCaptain':
      return api.makeCrewCaptain(op.crew, op.user)
    case 'leaveCrew':
      return api.leaveCrew(op.crew)
    case 'renameCrew':
      return api.renameCrew(op.crew, op.name)
    case 'setCrewJourney':
      return api.setCrewJourney(op.crew, op.courseId)
    case 'deleteCrew':
      return api.deleteCrew(op.crew)
    case 'crewBoard':
      return api.crewBoard(op.crew, op.from, op.to)
    case 'challenges':
      return api.challenges()
    case 'createChallenge':
      return api.createChallenge(op.challenge)
    case 'answerChallenge':
      return api.answerChallenge(op.id, op.join)
    case 'deleteChallenge':
      return api.deleteChallenge(op.id)
    case 'challengeBoard':
      return api.challengeBoard(op.id)
    // a crew's race, its book and its smack board: shapes checked by CommunityOpSchema, read again by the readers
    case 'crewRace':
      return api.race.race(op.crew)
    case 'crewAvatars':
      return api.race.avatars(op.crew)
    case 'setCrewRace': {
      const { info, bikeCourse, runCourse, swimCourse, ...rest } = op.patch
      return api.race.setRace(op.crew, {
        ...rest,
        ...(info !== undefined ? { info: info === null ? null : readInfo(info) } : {}),
        ...(bikeCourse !== undefined ? { bikeCourse: bikeCourse === null ? null : refuseCourse(readCourse(bikeCourse)) } : {}),
        ...(runCourse !== undefined ? { runCourse: runCourse === null ? null : refuseCourse(readCourse(runCourse)) } : {}),
        ...(swimCourse !== undefined ? { swimCourse: swimCourse === null ? null : refuseCourse(readCourse(swimCourse)) } : {}),
      })
    }
    case 'clearCrewRace':
      return api.race.clearRace(op.crew)
    case 'joinCrewRace':
      return api.race.join(op.race, op.shares, op.inBook)
    case 'raceField':
      return api.race.field(op.race)
    case 'sweepCrewPictures':
      return api.race.sweepPictures()
    case 'leaveCrewRace':
      return api.race.leave(op.race)
    case 'saveRaceCard': {
      const card = readRaceCard(op.card)
      if (!card) throw new Error('That race card isn’t one this app knows.')
      return api.race.saveCard(op.race, card, op.shares)
    }
    case 'retuneRaceLine': {
      const card = readRaceCard(op.card)
      if (!card) throw new Error('That race card isn’t one this app knows.')
      return api.race.retuneCard(op.race, card, op.shares)
    }
    case 'saveRaceResult':
      return api.race.saveResult(op.race, op.status, op.seconds)
    case 'raceEntries':
      return api.race.entries(op.race)
    case 'askBookie':
      return api.race.askBookie(op.race, op.user)
    case 'answerBookie':
      return api.race.answerBookie(op.race, op.accept)
    case 'dropBookie':
      return api.race.dropBookie(op.race)
    case 'bookieAsks':
      return api.race.bookieAsks()
    case 'placeBet':
      return api.race.placeBet(op.race, op.via, op.legs, op.odds, op.stake, op.currency ?? 'usd', op.key ?? null)
    case 'setBookHogbucks':
      return api.race.setBookHogbucks(op.race, op.on)
    case 'bookHogbucks':
      return api.race.bookHogbucks(op.race)
    case 'settleRaceBets':
      return api.race.settleRaceBets(op.race)
    case 'takeBet':
      return api.race.takeBet(op.id)
    case 'cancelBet':
      return api.race.cancelBet(op.id)
    case 'raceBets':
      return api.race.bets(op.race)
    case 'markSquare':
      return api.race.markSquare(op.race, op.payer, op.amount, op.on)
    case 'raceSquares':
      return api.race.squares(op.race)
    case 'raceHours':
      return api.race.hours(op.race)
    case 'raceList':
      return api.race.list(op.race)
    case 'addRaceListItem':
      return api.race.addListItem(op.race, op.list, op.slot, op.body)
    case 'answerRaceListItem':
      return api.race.answerListItem(op.id, op.accept)
    case 'dropRaceListItem':
      return api.race.dropListItem(op.id)
    case 'raceListAsks':
      return api.race.listAsks()
    case 'crewPost':
      return api.race.post(op.crew, op.post)
    case 'deleteCrewPost':
      return api.race.deletePost(op.id)
    case 'reactCrewPost':
      return api.race.react(op.id, op.kind, op.on)
    case 'crewPosts':
      return api.race.posts(op.crew, op.before, op.limit)
    case 'crewMentions':
      return api.race.mentions(op.since)
    case 'crewPicture':
      return api.race.picture(op.path)
  }
}
