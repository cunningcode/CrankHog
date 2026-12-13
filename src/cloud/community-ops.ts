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
      return api.saveProfile({ ...op.profile, status: op.profile.status ?? null, card: op.profile.card as unknown as ProfilePush['card'], avatar: op.profile.avatar as unknown as ProfilePush['avatar'] })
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
    case 'activities':
      return api.activities(op.from, op.to)
    case 'feed':
      return api.feed(op.limit, op.before)
    case 'ride':
      return api.ride(op.activityId)
    case 'rideStreams':
      return api.rideStreams(op.activityId)
    case 'kudos':
      return api.kudos(op.activityId, op.on)
    case 'comment':
      return api.comment(op.activityId, op.body)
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
    case 'riderProfile':
      return api.riderProfile(op.userId)
    case 'riderAvatar':
      return api.riderAvatar(op.userId)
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
      return api.react(op.activityId, op.kind, op.on)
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
      return api.race.placeBet(op.race, op.via, op.legs, op.odds, op.stake)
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
